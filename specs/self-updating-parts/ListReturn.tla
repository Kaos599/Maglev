----------------------------- MODULE ListReturn -----------------------------
CONSTANTS Case, Broken
VARIABLES phase, draining, active, returned, pending, due, fresh, sourceStarted, filterStarted, charged, lost
vars == <<phase, draining, active, returned, pending, due, fresh, sourceStarted, filterStarted, charged, lost>>

Init == /\ phase = CASE Case = "drain" -> "drain" [] Case = "return" -> "filter" [] OTHER -> "waiting"
        /\ draining = (Case = "drain") /\ active = TRUE /\ returned = FALSE
        /\ pending = (Case = "expiry") /\ due = TRUE /\ fresh = TRUE
        /\ sourceStarted = FALSE /\ filterStarted = FALSE /\ charged = FALSE /\ lost = FALSE

Settle == /\ phase = "drain" /\ draining' = FALSE /\ phase' = "ready"
          /\ UNCHANGED <<active, returned, pending, due, fresh, sourceStarted, filterStarted, charged, lost>>
DrainTimeout == /\ phase = "drain" /\ phase' = IF Broken THEN "ready" ELSE "deferred"
                /\ UNCHANGED <<draining, active, returned, pending, due, fresh, sourceStarted, filterStarted, charged, lost>>
Attempt == /\ phase = "ready" /\ phase' = "done" /\ sourceStarted' = ~draining /\ charged' = TRUE
           /\ UNCHANGED <<draining, active, returned, pending, due, fresh, filterStarted, lost>>
Leave == /\ phase = "filter" /\ active /\ active' = FALSE
         /\ UNCHANGED <<phase, draining, returned, pending, due, fresh, sourceStarted, filterStarted, charged, lost>>
Return == /\ phase = "filter" /\ ~active /\ active' = TRUE /\ returned' = TRUE
          /\ pending' = ~Broken
          /\ UNCHANGED <<phase, draining, due, fresh, sourceStarted, filterStarted, charged, lost>>
FilterWait == /\ phase = "filter" /\ returned /\ phase' = "done"
              /\ lost' = ~pending /\ UNCHANGED <<draining, active, returned, pending, due, fresh, sourceStarted, filterStarted, charged>>
Expire == /\ phase = "waiting" /\ fresh /\ fresh' = FALSE
          /\ UNCHANGED <<phase, draining, active, returned, pending, due, sourceStarted, filterStarted, charged, lost>>
Start == /\ phase = "waiting" /\ phase' = "done" /\ filterStarted' = TRUE /\ charged' = TRUE
         /\ sourceStarted' = (~fresh /\ ~Broken) /\ UNCHANGED <<draining, active, returned, pending, due, fresh, lost>>
Next == Settle \/ DrainTimeout \/ Attempt \/ Leave \/ Return \/ FilterWait \/ Expire \/ Start
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoOverlap == ~(draining /\ sourceStarted)
NoFalseCharge == charged => ~draining
ReturnKept == ~lost
FreshAtStart == (phase = "done" /\ filterStarted /\ ~fresh) => sourceStarted
DrainReleased == <>(phase \in {"deferred", "done"})
=============================================================================
