------------------------- MODULE RecheckSnapshot -------------------------
\* Two finished handles for one ID. Their stamps differ. Only replacement
\* and publication take the tick lock. Collection can overlap replacement.
CONSTANT Design
VARIABLES owner, stage, saved, lateDrop
vars == <<owner, stage, saved, lateDrop>>
Handles == {"A", "B"}
Init == /\ owner = "A" /\ saved = "none"
        /\ stage = [h \in Handles |-> IF h = "A" THEN "live" ELSE "waiting"]
        /\ lateDrop = (Design = "drop")
Collect(h) ==
    /\ stage[h] = "live"
    /\ stage' = [stage EXCEPT ![h] = "collected"]
    /\ UNCHANGED <<owner, saved, lateDrop>>
Replace ==
    /\ owner = "A"
    /\ owner' = "B" /\ saved' = "none"
    /\ stage' = [stage EXCEPT !["B"] = "live"]
    /\ UNCHANGED lateDrop
Publish(h) ==
    /\ stage[h] = "collected"
    /\ stage' = [stage EXCEPT ![h] = "done"]
    /\ saved' = IF Design = "early" \/ (IF Design = "reversed" THEN owner # h ELSE owner = h)
                THEN h ELSE saved
    /\ UNCHANGED <<owner, lateDrop>>
DropAfterUnlock ==
    /\ lateDrop /\ lateDrop' = FALSE /\ saved' = "none"
    /\ UNCHANGED <<owner, stage>>
Done == (\A h \in Handles : stage[h] = "done") /\ ~lateDrop /\ UNCHANGED vars
Next == Done \/ Replace \/ DropAfterUnlock \/ (\E h \in Handles : Collect(h) \/ Publish(h))
Spec == Init /\ [][Next]_vars /\ WF_vars(Replace)
        /\ (\A h \in Handles : WF_vars(Collect(h)) /\ WF_vars(Publish(h)))
FreshSurvives == stage["B"] = "done" => saved = "B"
OnlyCurrent == saved = "none" \/ saved = owner
Settles == <>(\A h \in Handles : stage[h] = "done")
=============================================================================
