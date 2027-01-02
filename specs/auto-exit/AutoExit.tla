---- MODULE AutoExit ----
CONSTANT Wait
VARIABLES armed, fired, blocked
vars == <<armed, fired, blocked>>
Init == /\ armed = FALSE /\ fired = FALSE /\ blocked = FALSE
Poll == /\ ~fired
        /\ \E row \in {"active", "removed", "finished", "paused"}:
             /\ blocked' \in BOOLEAN
             /\ armed' = (row = "active" \/ (armed /\ row # "removed"))
             /\ fired' = (row = "finished" /\ armed' /\ (~Wait \/ ~blocked'))
Next == Poll \/ (fired /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
OnlyAfterDownload == fired => armed
WaitForWork == fired => ~blocked
====
