----------------------------- MODULE BrowserHome -----------------------------
VARIABLE saved, privateMode, destination
vars == <<saved, privateMode, destination>>
Init == /\ saved = FALSE /\ privateMode = FALSE /\ destination = "start"
Configure == /\ saved' \in BOOLEAN /\ UNCHANGED <<privateMode, destination>>
Switch == /\ privateMode' = ~privateMode /\ destination' = "start" /\ UNCHANGED saved
Home == /\ destination' = IF saved /\ ~privateMode THEN "home" ELSE "start"
        /\ UNCHANGED <<saved, privateMode>>
Explicit == /\ destination' = "link" /\ UNCHANGED <<saved, privateMode>>
Next == Configure \/ Switch \/ Home \/ Explicit
Spec == Init /\ [][Next]_vars
PrivateStaysLocal == privateMode => destination # "home"
=============================================================================
