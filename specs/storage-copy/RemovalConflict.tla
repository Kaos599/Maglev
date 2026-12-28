---- MODULE RemovalConflict ----
EXTENDS Naturals
CONSTANTS Design, WaitTicks
VARIABLES owner, request, ticks
vars == <<owner, request, ticks>>

Init == /\ owner \in {"starting", "changingFile"}
        /\ request = "ready" /\ ticks = 0

Try == /\ request = "ready"
       /\ request' = CASE owner = "none" -> "admitted"
                      [] Design = "no-wait" -> "refusedEarly"
                      [] OTHER -> "waiting"
       /\ UNCHANGED <<owner, ticks>>

Release == /\ owner # "none" /\ owner' = "none"
           /\ UNCHANGED <<request, ticks>>

Wake == /\ owner = "none" /\ request = "waiting"
        /\ request' = "ready" /\ UNCHANGED <<owner, ticks>>

Tick == /\ request = "waiting" /\ ticks < WaitTicks
        /\ ticks' = ticks + 1
        /\ request' = IF ticks' = WaitTicks THEN "expired" ELSE request
        /\ UNCHANGED owner

Next == Try \/ Release \/ Wake \/ Tick
Spec == Init /\ [][Next]_vars /\ WF_vars(Try) /\ WF_vars(Tick \/ Wake)
NoEarlyRefusal == request # "refusedEarly"
NoAdmissionWhileBusy == request = "admitted" => owner = "none"
Settles == <>(request \in {"admitted", "expired"})
====
