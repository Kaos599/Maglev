--------------------------- MODULE HandoffCache ---------------------------
EXTENDS Naturals
\* A successful card read has passed its first disk eligibility check.
\* Staging keeps the answer in memory until the final holder has detached.
CONSTANT Design
VARIABLES holds, hidden, write, explicit
vars == <<holds, hidden, write, explicit>>

Init == /\ holds \in {1, 2}
        /\ hidden = FALSE /\ explicit = FALSE
        /\ write = "checked"

Stage == /\ write = "checked"
         /\ write' = IF hidden /\ Design # "staleCheck" THEN "dropped" ELSE "staged"
         /\ UNCHANGED <<holds, hidden, explicit>>

HandOff == /\ holds > 0 /\ ~hidden
           /\ hidden' = TRUE /\ explicit' = TRUE
           /\ write' = IF write = "staged" /\ Design # "keepPending" THEN "dropped" ELSE write
           /\ UNCHANGED holds

Release == /\ holds > 0 /\ write # "checked"
           /\ holds' = IF holds = 2 THEN 1 ELSE 0
           /\ write' = IF write = "staged" /\ (holds = 1 \/ Design = "early")
                       THEN "claimed" ELSE write
           /\ UNCHANGED <<hidden, explicit>>

Publish == /\ write = "claimed" /\ write' = "disk"
           /\ UNCHANGED <<holds, hidden, explicit>>

Spec == Init /\ [][Stage \/ HandOff \/ Release \/ Publish]_vars
NoPrivateWrite == hidden => write \notin {"claimed", "disk"}
KeepsChoice == hidden => explicit
OrdinaryCache == ~hidden /\ holds = 0 => write \in {"claimed", "disk"}
=============================================================================
