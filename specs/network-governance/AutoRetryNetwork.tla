---- MODULE AutoRetryNetwork ----
EXTENDS Naturals
CONSTANT Design
VARIABLES listed, network, evaluated, allowed, remaining, staleCharge, extraWake
vars == <<listed, network, evaluated, allowed, remaining, staleCharge, extraWake>>

(* An allowed Wi-Fi default changes to a blocked default. Its evaluation
   can wait on the control thread while AutoRetry uses the completed list. *)
Init ==
    /\ listed = FALSE /\ network = 0 /\ evaluated = 0 /\ allowed = TRUE
    /\ remaining = 0 /\ staleCharge = FALSE /\ extraWake = FALSE

ReadList ==
    /\ ~listed /\ listed' = TRUE
    /\ UNCHANGED <<network, evaluated, allowed, remaining, staleCharge, extraWake>>

PublishDefault ==
    /\ listed /\ network = 0 /\ network' = 1
    /\ UNCHANGED <<listed, evaluated, allowed, remaining, staleCharge, extraWake>>

Evaluate ==
    /\ evaluated # network /\ evaluated' = network
    /\ allowed' = (network = 2)
    /\ remaining' = IF network = 1 THEN 3 ELSE 0
    /\ UNCHANGED <<listed, network, staleCharge, extraWake>>

TimerFails ==
    /\ evaluated = network /\ network = 1
    /\ (remaining > 0 \/ Design = "unbounded")
    /\ remaining' = IF remaining > 0 THEN remaining - 1 ELSE 0
    /\ extraWake' = (extraWake \/ remaining = 0)
    /\ UNCHANGED <<listed, network, evaluated, allowed, staleCharge>>

NewDefault ==
    /\ network = 1 /\ evaluated = 1 /\ remaining = 0
    /\ network' = 2
    /\ UNCHANGED <<listed, evaluated, allowed, remaining, staleCharge, extraWake>>

Admit ==
    /\ listed /\ allowed /\ (evaluated = network \/ Design = "stale")
    /\ staleCharge' = (staleCharge \/ evaluated # network)
    /\ listed' = FALSE
    /\ UNCHANGED <<network, evaluated, allowed, remaining, extraWake>>

Next == ReadList \/ PublishDefault \/ Evaluate \/ TimerFails \/ NewDefault \/ Admit
Spec == Init /\ [][Next]_vars /\ WF_vars(Evaluate)

NoStaleCharge == ~staleCharge
BoundedWakeups == ~extraWake
RecoversOnNewDefault == (network = 2) ~> (evaluated = 2 /\ allowed)
====
