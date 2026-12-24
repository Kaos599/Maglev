------------------------ MODULE MarkedVideo ------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES stage, held, actual, offered
vars == <<stage, held, actual, offered>>
Init == /\ stage = "read" /\ held \in BOOLEAN
        /\ actual \in {"original", "replacement", "missingId", "otherProvider"}
        /\ offered = FALSE
\* The saved post mark identifies the original. All replies offer the same quality.
Check == /\ stage = "read" /\ stage' = "done"
         /\ offered' = (actual = "original"
                         \/ (Design = "idOnly" /\ actual = "otherProvider")
                         \/ (Design = "quality" /\ ~held))
         /\ UNCHANGED <<held, actual>>
Next == Check \/ (stage = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Check)
SameVideo == stage = "done" => (offered = (actual = "original"))
Settles == <>(stage = "done")
==================================================================
