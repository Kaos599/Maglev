---- MODULE FileCheck ----
VARIABLES phase, automatic, requested
vars == <<phase,automatic,requested>>
Init == /\ phase = "active" /\ automatic = FALSE /\ requested = FALSE
Next ==
  \/ /\ phase = "active" /\ automatic' = ~automatic /\ UNCHANGED <<phase,requested>>
  \/ /\ phase = "active" /\ phase' = (IF automatic THEN "reading" ELSE "idle") /\ UNCHANGED <<automatic,requested>>
  \/ /\ phase \in {"idle","failed","ready"} /\ phase' = "reading" /\ requested' = TRUE /\ UNCHANGED automatic
  \/ /\ phase = "reading" /\ phase' \in {"ready","failed"} /\ UNCHANGED <<automatic,requested>>
  \/ /\ phase = "ready" /\ phase' = "confirm" /\ UNCHANGED <<automatic,requested>>
  \/ /\ phase = "confirm" /\ phase' \in {"ready","external"} /\ UNCHANGED <<automatic,requested>>
  \/ /\ phase = "external" /\ phase' = "ready" /\ UNCHANGED <<automatic,requested>>
Spec == Init /\ [][Next]_vars
ReadWithConsent == phase = "reading" => automatic \/ requested
ExternalOnlyAfterConfirmation == [][phase' = "external" => phase = "confirm"]_vars
====
