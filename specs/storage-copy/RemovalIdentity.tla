---- MODULE RemovalIdentity ----
CONSTANT Broken
VARIABLES target, state, deleted
vars == <<target, state, deleted>>
Init == target = "original" /\ state = "busy" /\ deleted = "none"
Replace == /\ state \in {"busy","ready"} /\ target = "original"
           /\ target' = "replacement" /\ UNCHANGED <<state, deleted>>
Release == /\ state = "busy" /\ state' = "ready" /\ UNCHANGED <<target, deleted>>
Timeout == /\ state = "busy" /\ state' = "refused" /\ UNCHANGED <<target, deleted>>
Admit == /\ state = "ready" /\ target' = target
         /\ IF target = "original" \/ Broken
               THEN state' = "done" /\ deleted' = target
               ELSE state' = "refused" /\ deleted' = deleted
Next == Replace \/ Release \/ Timeout \/ Admit
Spec == Init /\ [][Next]_vars /\ WF_vars(Release \/ Timeout) /\ WF_vars(Admit)
OriginalOnly == deleted # "replacement"
Completes == <>(state \in {"refused","done"})
====
