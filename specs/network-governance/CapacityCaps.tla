-------------------------- MODULE CapacityCaps ---------------------------
CONSTANT Design
VARIABLES kind, phase, live, sampled, installed, confirmed, skipped, bad, changed
vars == <<kind, phase, live, sampled, installed, confirmed, skipped, bad, changed>>
Init == /\ kind \in {"startup", "guard", "retry", "ordinary"}
        /\ phase = "measure" /\ live = 0 /\ sampled = 0
        /\ installed = IF kind = "startup" THEN 2 ELSE 0
        /\ confirmed = (kind \in {"guard", "retry"})
        /\ skipped = FALSE /\ bad = FALSE /\ changed = FALSE

\* One policy or effective speed boundary. At startup, 2 is the cap
\* persisted by Rust during an earlier speed window.
Change == /\ ~changed /\ changed' = TRUE /\ live = 0 /\ phase \in {"measure", "checked"} /\ live' = 1
          /\ UNCHANGED <<kind, phase, sampled, installed, confirmed, skipped, bad>>
Measure == /\ phase = "measure" /\ phase' = "checked"
           /\ UNCHANGED <<kind, live, sampled, installed, confirmed, skipped, bad, changed>>
AcknowledgeCap ==
    /\ kind \in {"startup", "ordinary"} /\ phase = "checked" /\ ~confirmed
    /\ confirmed' \in BOOLEAN
    /\ installed' = IF confirmed' THEN sampled ELSE installed
    /\ UNCHANGED <<kind, phase, live, sampled, skipped, bad, changed>>
Publish ==
    /\ phase = "checked"
    /\ LET unsafe == (kind = "guard" /\ Design = "periodic")
                    \/ (kind = "startup" /\ Design = "trust-restored")
           allowed == (live = sampled /\ confirmed) \/ unsafe
       IN /\ phase' = IF allowed THEN "released" ELSE "waiting"
          /\ bad' = allowed /\ (live # sampled \/ installed # live \/ ~confirmed)
          /\ skipped' = (~allowed /\ live # sampled)
    /\ UNCHANGED <<kind, live, sampled, installed, confirmed, changed>>
ReturnToSame == /\ phase = "waiting" /\ live = 1 /\ live' = 0
                /\ UNCHANGED <<kind, phase, sampled, installed, confirmed, skipped, bad, changed>>
Reconcile ==
    /\ phase = "waiting"
    /\ (Design # "same-snapshot" \/ ~skipped \/ sampled # live)
    /\ phase' = "checked" /\ sampled' = live
    /\ installed' = live /\ confirmed' = TRUE /\ skipped' = FALSE
    /\ UNCHANGED <<kind, live, bad, changed>>
Next == Change \/ Measure \/ AcknowledgeCap \/ Publish \/ ReturnToSame \/ Reconcile
Spec == Init /\ [][Next]_vars /\ WF_vars(Measure) /\ WF_vars(Publish)
        /\ WF_vars(Reconcile) /\ WF_vars(AcknowledgeCap)
Safe == ~bad
Reconsidered == (phase = "waiting" /\ skipped /\ sampled = live) ~> (phase # "waiting")
=========================================================================
