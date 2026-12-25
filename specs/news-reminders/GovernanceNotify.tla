---- MODULE GovernanceNotify ----
CONSTANT Design
VARIABLE phase, held, released
vars == <<phase, held, released>>

Init == /\ phase = "notifying" /\ held = FALSE /\ released = FALSE

Allow == /\ phase = "notifying"
         /\ phase' = IF Design = "waiting" THEN "waiting" ELSE "deferred"
         /\ UNCHANGED <<held, released>>
Restrict == /\ phase \in {"deferred", "waiting"}
            /\ phase' = "hold-returned"
            /\ held' = (phase # "waiting")
            /\ UNCHANGED released
FinishNotify == /\ phase = "hold-returned" /\ phase' = "ready"
                /\ UNCHANGED <<held, released>>
Retry == /\ phase = "ready" /\ phase' = "done"
         /\ released' = ~held /\ UNCHANGED held
Next == Allow \/ Restrict \/ FinishNotify \/ Retry
Spec == Init /\ [][Next]_vars

HoldsCanReachRust == (phase \in {"hold-returned", "ready", "done"}) => held
NoStaleAllow == ~released
====
