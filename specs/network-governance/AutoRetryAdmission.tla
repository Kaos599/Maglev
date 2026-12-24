---- MODULE AutoRetryAdmission ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, input, published, confirmed, allowed, newsHeld, staleCharge
vars == <<phase, input, published, confirmed, allowed, newsHeld, staleCharge>>

(* One policy change while a worker has an eligible row. The reminder
   monitor can delay admission, but it is released before native work. *)
Init ==
    /\ phase = "listed"
    /\ input \in {"network", "power", "storage", "scheduleBoundary", "scheduleHold"}
    /\ published = 0 /\ confirmed = 0 /\ allowed = TRUE
    /\ newsHeld \in BOOLEAN /\ staleCharge = FALSE

Precheck ==
    /\ phase = "listed" /\ phase' = "waiting"
    /\ UNCHANGED <<input, published, confirmed, allowed, newsHeld, staleCharge>>

Publish ==
    /\ phase \in {"listed", "waiting", "entered"} /\ published = 0 /\ published' = 1
    /\ UNCHANGED <<phase, input, confirmed, allowed, newsHeld, staleCharge>>

Confirm ==
    /\ confirmed # published /\ confirmed' = published /\ allowed' = FALSE
    /\ UNCHANGED <<phase, input, published, newsHeld, staleCharge>>

ReleaseNews ==
    /\ newsHeld /\ newsHeld' = FALSE
    /\ UNCHANGED <<phase, input, published, confirmed, allowed, staleCharge>>

EnterNews ==
    /\ phase = "waiting" /\ ~newsHeld /\ phase' = "entered"
    /\ UNCHANGED <<input, published, confirmed, allowed, newsHeld, staleCharge>>

Dispatch ==
    /\ phase = "entered"
    /\ LET current == confirmed = published \/ Design = "early"
                       \/ (Design = "networkOnly" /\ input # "network")
                       \/ (Design = "withoutSchedule" /\ input \in {"scheduleBoundary", "scheduleHold"})
           charge == current /\ allowed
       IN /\ phase' = IF charge THEN "charged" ELSE "deferred"
          /\ staleCharge' = (charge /\ confirmed # published)
    /\ UNCHANGED <<input, published, confirmed, allowed, newsHeld>>

Next == Precheck \/ Publish \/ Confirm \/ ReleaseNews \/ EnterNews \/ Dispatch
Spec == Init /\ [][Next]_vars /\ WF_vars(Precheck) /\ WF_vars(ReleaseNews)
        /\ WF_vars(EnterNews) /\ WF_vars(Dispatch)

NoStaleCharge == ~staleCharge
StableRetry == published # 0 \/ phase # "deferred"
Settles == <>(phase \in {"charged", "deferred"})
====
