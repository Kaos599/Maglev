--------------------------- MODULE GroupHeader ---------------------------
CONSTANT DESIGN
VARIABLES mode, target, current, writes, changed
vars == <<mode, target, current, writes, changed>>
Init == /\ mode = "closed" /\ target = 0 /\ current = 0 /\ writes = 0 /\ changed = FALSE
Start == /\ mode = "closed"
         /\ mode' \in {"rename", "colour"}
         /\ target' = current /\ UNCHANGED <<current,writes,changed>>
Replace == /\ mode \in {"rename","colour"}
           /\ current' = 1 /\ changed' = TRUE
           /\ mode' = IF DESIGN = "stale" THEN mode ELSE "done"
           /\ UNCHANGED <<target,writes>>
Cancel == /\ mode \in {"rename","colour"}
          /\ mode' = "done" /\ UNCHANGED <<target,current,changed,writes>>
Commit == /\ mode \in {"rename","colour"}
          /\ mode' = "done" /\ writes' = 1 /\ UNCHANGED <<target,current,changed>>
Next == Start \/ Replace \/ Cancel \/ Commit \/ (mode = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
SameGroup == writes = 1 => target = current
NeverReplay == changed => writes = 0
ClosedOnce == writes = 1 => mode = "done"
============================================================================
