----------------------- MODULE ListPersistentRetry -----------------------
CONSTANT Broken
Rows == {"sources", "ad"}
VARIABLES durable, cooling, phase, bad
vars == <<durable, cooling, phase, bad>>
Init == /\ durable = {} /\ cooling = {} /\ phase = "ready" /\ bad = FALSE
Fail(row) == /\ phase = "ready" /\ row \in Rows
             /\ durable' = durable \cup {row}
             /\ cooling' = IF Broken = "isolation" THEN Rows ELSE cooling \cup {row}
             /\ UNCHANGED <<phase, bad>>
Restart == /\ phase = "ready" /\ cooling' = IF Broken = "restart" THEN {} ELSE durable
           /\ UNCHANGED <<durable, phase, bad>>
Auto(row) == /\ phase = "ready" /\ row \in Rows /\ row \notin cooling
             /\ bad' = (row \in durable) /\ UNCHANGED <<durable, cooling, phase>>
ManualSuccess(row) == /\ phase = "ready" /\ row \in Rows
                      /\ durable' = durable \ {row} /\ cooling' = cooling \ {row}
                      /\ UNCHANGED <<phase, bad>>
Expire(row) == ManualSuccess(row)
Next == Restart \/ (\E row \in Rows : Fail(row) \/ Auto(row) \/ ManualSuccess(row) \/ Expire(row)) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoEarlyRetry == ~bad
RowIsolation == cooling \subseteq durable
=============================================================================
