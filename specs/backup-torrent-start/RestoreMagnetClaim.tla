---- MODULE RestoreMagnetClaim ----
CONSTANT AtomicClaim
VARIABLES phase, durable, live
vars == <<phase, durable, live>>
Init == /\ phase = "ready" /\ durable = FALSE /\ live = FALSE
SplitInsert == /\ ~AtomicClaim /\ phase = "ready"
               /\ phase' = "inserted" /\ live' = TRUE
               /\ UNCHANGED durable
TickSave == /\ phase = "inserted" /\ ~durable
            /\ durable' = live /\ UNCHANGED <<phase, live>>
Save == /\ phase \in {"ready", "inserted"}
        /\ AtomicClaim \/ phase = "inserted"
        /\ phase' = "accepted" /\ durable' = TRUE /\ live' = TRUE
Reject == /\ phase \in {"ready", "inserted"}
          /\ AtomicClaim \/ phase = "inserted"
          /\ phase' = "rejected" /\ live' = FALSE /\ UNCHANGED durable
Restart == /\ phase = "rejected" /\ ~live /\ durable
           /\ live' = durable /\ UNCHANGED <<phase, durable>>
Next == SplitInsert \/ TickSave \/ Save \/ Reject \/ Restart
Spec == Init /\ [][Next]_vars
NoRejectedRestore == phase = "rejected" => ~live
OnlyAcceptedIsDurable == durable => phase = "accepted"
====
