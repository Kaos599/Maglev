--------------------------- MODULE StreamEvidence ---------------------------
CONSTANT Design
VARIABLES mode, candidate, outcome
vars == <<mode, candidate, outcome>>
Init == /\ mode \in {"refresh", "playing", "range", "private"}
        /\ candidate \in {"selected", "other"}
        /\ outcome = "pending"
Decide == /\ outcome = "pending"
          /\ outcome' = IF candidate = "selected" \/ Design = mode
                        THEN candidate ELSE "refused"
          /\ UNCHANGED <<mode, candidate>>
Spec == Init /\ [][Decide]_vars
Identity == outcome # "other"
=============================================================================
