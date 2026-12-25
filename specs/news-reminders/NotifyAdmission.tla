---- MODULE NotifyAdmission ----
CONSTANT Design
VARIABLES notice, normal, hold, raced
vars == <<notice, normal, hold, raced>>

Init ==
    /\ notice = "reserved" /\ normal = FALSE /\ raced = FALSE
    /\ hold \in {"none", "requested"}

Claim ==
    /\ notice = "reserved"
    /\ notice' = IF normal \/ hold = "applied" THEN "discarded" ELSE "claimed"
    /\ UNCHANGED <<normal, hold, raced>>

Start ==
    /\ ~normal /\ (notice # "claimed" \/ Design = "unguarded")
    /\ normal' = TRUE /\ UNCHANGED <<notice, hold, raced>>

Restrict ==
    /\ hold = "requested" /\ (notice # "claimed" \/ Design # "wait")
    /\ hold' = "applied"
    /\ normal' = (normal \/ Design = "pump")
    /\ UNCHANGED <<notice, raced>>

Notify ==
    /\ notice = "claimed" /\ notice' = "posted"
    /\ raced' = normal /\ UNCHANGED <<normal, hold>>

Next == Claim \/ Start \/ Restrict \/ Notify
Spec == Init /\ [][Next]_vars /\ WF_vars(Restrict)
NoStartDuringNotify == ~raced
HoldDoesNotWait == (hold = "requested") ~> (hold = "applied")
====
