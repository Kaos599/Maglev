---- MODULE WarmInitResult ----
CONSTANT Design
VARIABLES phase, saved, applied, reply, running
vars == <<phase, saved, applied, reply, running>>

Init ==
    /\ phase = "save" /\ saved = FALSE /\ applied = FALSE
    /\ reply = "pending" /\ running = TRUE

Save ==
    /\ phase = "save" /\ saved' \in BOOLEAN
    /\ phase' = IF saved' THEN "apply" ELSE "reply"
    /\ UNCHANGED <<applied, reply, running>>

Apply ==
    /\ phase = "apply" /\ applied' \in BOOLEAN /\ phase' = "reply"
    /\ UNCHANGED <<saved, reply, running>>

Reply ==
    /\ phase = "reply" /\ phase' = "done"
    /\ reply' = IF applied \/ Design = "force-ok" THEN "ok" ELSE "error"
    /\ UNCHANGED <<saved, applied, running>>

Spec == Init /\ [][Save \/ Apply \/ Reply]_vars
ReportsOutcome == (phase = "done") => ((reply = "ok") = (saved /\ applied))
KeepsSession == running
====
