---- MODULE QuickVideoClip ----
CONSTANT Design
VARIABLES phase, wanted, primary, available, indexed, result
vars == <<phase, wanted, primary, available, indexed, result>>

Init ==
    /\ phase = "saved" /\ wanted = "first" /\ primary = "first"
    /\ available = TRUE /\ indexed = "none" /\ result = "none"

Expire ==
    /\ phase = "saved" /\ phase' = "waiting"
    /\ wanted' = IF Design = "forget" THEN "none" ELSE wanted
    /\ UNCHANGED <<primary, available, indexed, result>>

ReadAgain ==
    /\ phase = "waiting" /\ phase' = "read"
    /\ primary' \in {"first", "second"} /\ available' \in BOOLEAN
    /\ primary' = "first" => available'
    /\ UNCHANGED <<wanted, indexed, result>>

ReadPosition ==
    /\ phase = "read" /\ wanted = "first" /\ primary # wanted /\ available
    /\ phase' = "indexed" /\ indexed' \in {"first", "second"}
    /\ UNCHANGED <<wanted, primary, available, result>>

Finish ==
    /\ phase \in {"read", "indexed"}
    /\ LET candidate == IF phase = "indexed" THEN indexed ELSE primary
       IN /\ result' = IF wanted = "none" \/ candidate = wanted \/ (phase = "indexed" /\ Design = "trust-slot")
                       THEN candidate ELSE "failed"
    /\ phase' = IF result' = "failed" THEN "failed" ELSE "saved-file"
    /\ UNCHANGED <<wanted, primary, available, indexed>>

Retry ==
    /\ phase = "failed" /\ phase' = "waiting" /\ result' = "none"
    /\ UNCHANGED <<wanted, primary, available, indexed>>

Spec == Init /\ [][Expire \/ ReadAgain \/ ReadPosition \/ Finish \/ Retry]_vars
ExactClip == result \in {"none", "failed", "first"}
KeepsIdentity == Design = "forget" \/ wanted = "first"
====
