------------------------------ MODULE Recovery ------------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES state, expired, discovered, payload, owner, listed
vars == <<state, expired, discovered, payload, owner, listed>>
Init == /\ state \in {"missing", "wrong", "corrupt", "storage"}
        /\ expired \in BOOLEAN /\ discovered = FALSE /\ payload = TRUE
        /\ owner = TRUE /\ listed = FALSE
Fail == /\ state \in {"missing", "wrong", "corrupt", "storage"}
        /\ state' = "deferred"
        /\ discovered' = (state = "missing" /\ (~expired \/ Design = "late"))
        /\ owner' = (state = "missing" \/ Design # "lost")
        /\ payload' = (state # "wrong" \/ Design # "mismatch")
        /\ listed' = (Design # "hidden")
        /\ UNCHANGED expired
Retry == /\ state = "deferred" /\ state' \in {"active", "deferred"}
         /\ UNCHANGED <<expired, discovered, payload, owner, listed>>
KeepFiles == /\ state = "deferred" /\ state' = "removed"
             /\ payload' = (Design # "erase") /\ listed' = FALSE /\ owner' = FALSE
             /\ UNCHANGED <<expired, discovered>>
Restart == /\ state \in {"active","removed"} /\ state' = "reopened"
           /\ UNCHANGED <<expired, discovered, payload, owner, listed>>
Next == Fail \/ Retry \/ KeepFiles \/ Restart \/ (state = "reopened" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Fail)
Safe == /\ payload /\ (expired => ~discovered)
        /\ (state \in {"deferred","active"} => (owner /\ listed))
        /\ (state \in {"removed","reopened"} => (listed = owner))
=============================================================================
