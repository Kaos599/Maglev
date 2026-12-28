---- MODULE SourceAutoChoice ----
CONSTANT Optimistic
VARIABLES optedIn, loaded, handedOff
vars == <<optedIn, loaded, handedOff>>
Init == /\ optedIn \in BOOLEAN /\ loaded = FALSE /\ handedOff = FALSE
Read == /\ ~loaded /\ loaded' = TRUE /\ UNCHANGED <<optedIn, handedOff>>
Request == /\ ~handedOff
           /\ (IF loaded THEN optedIn ELSE Optimistic)
           /\ handedOff' = TRUE /\ UNCHANGED <<optedIn, loaded>>
Next == Read \/ Request
Spec == Init /\ [][Next]_vars
KnownOptIn == handedOff => loaded /\ optedIn
====
