---- MODULE AutoRetryGovernance ----
EXTENDS Naturals
CONSTANT Design, Scenario
VARIABLES wantHold, otherHeld, active, ack, failuresLeft, charged
vars == <<wantHold, otherHeld, active, ack, failuresLeft, charged>>

(* A single rule changes while a second rule may already hold. AutoRetry
   observes the result of a whole pass under the same monitor as the sender. *)
Init ==
    /\ wantHold \in IF Scenario = "both" THEN BOOLEAN ELSE {Scenario = "hold"}
    /\ otherHeld \in BOOLEAN
    /\ active = ~wantHold
    /\ ack = "sending"
    /\ failuresLeft \in 1..3
    /\ charged = FALSE

FailedReply ==
    /\ failuresLeft > 0
    /\ active' \in {active, wantHold}
    /\ ack' = IF Design = "forget" THEN "absent" ELSE "unknown"
    /\ failuresLeft' = failuresLeft - 1
    /\ UNCHANGED <<wantHold, otherHeld, charged>>

ConfirmedReply ==
    /\ failuresLeft = 0 /\ ack \in {"absent", "unknown"}
    /\ active' = wantHold
    /\ ack' = IF wantHold THEN "held" ELSE "allowed"
    /\ UNCHANGED <<wantHold, otherHeld, failuresLeft, charged>>

CanRetry == ~otherHeld /\ ack \in {"allowed", "absent"}

AutoRetry ==
    /\ CanRetry /\ ~charged
    /\ charged' = TRUE
    /\ UNCHANGED <<wantHold, otherHeld, active, ack, failuresLeft>>

Next == FailedReply \/ ConfirmedReply \/ AutoRetry
Spec == Init /\ [][Next]_vars /\ WF_vars(FailedReply) /\ WF_vars(ConfirmedReply)

ChargeOnlyWhenAllowed == charged => (ack = "allowed" /\ ~wantHold /\ ~active /\ ~otherHeld)
Recovers == <> (ack \in {"held", "allowed"} /\ (CanRetry = (~wantHold /\ ~otherHeld)))
====
