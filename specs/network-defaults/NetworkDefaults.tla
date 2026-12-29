---- MODULE NetworkDefaults ----
VARIABLES list, lastGood, privacy, applied
vars == <<list, lastGood, privacy, applied>>
Init == /\ list = 0 /\ lastGood = 0 /\ privacy = "unknown" /\ applied = FALSE
Refresh == /\ list' \in {1,2} /\ lastGood' = list'
           /\ UNCHANGED <<privacy, applied>>
FailedRefresh == UNCHANGED vars
Resolve == /\ privacy = "unknown" /\ privacy' \in {"public","private","existing"}
           /\ applied' = (privacy' = "public" /\ list # 0)
           /\ UNCHANGED <<list, lastGood>>
Spec == Init /\ [][Refresh \/ FailedRefresh \/ Resolve]_vars
Safe == list = lastGood /\ (applied => privacy = "public")
====
