---- MODULE RestoreOwner ----
CONSTANT Design
VARIABLES disk, cached, paired, state, selected, sent
vars == <<disk,cached,paired,state,selected,sent>>
\* One saved job belongs to B. A replacement may have reached disk before a crash.
Init == /\ disk \in {"A","B"}
        /\ cached \in {"A","B","unknown"} /\ paired \in BOOLEAN
        /\ paired => cached = disk
        /\ state = "boot" /\ selected = "none" /\ sent = "none"
Handover ==
  /\ state = "boot"
  /\ state' = IF Design = "early" THEN "ready" ELSE "checking"
  /\ selected' = IF paired \/ Design = "legacy" THEN cached ELSE "unknown"
  /\ UNCHANGED <<disk,cached,paired,sent>>
Check ==
  /\ state = "checking"
  /\ state' = CASE selected = "B" -> "ready"
                 [] selected = "A" -> "held"
                 [] OTHER -> IF Design = "guess" THEN "ready" ELSE "held"
  /\ UNCHANGED <<disk,cached,paired,selected,sent>>
Step ==
  /\ state = "ready"
  /\ sent' = disk /\ state' = "done"
  /\ UNCHANGED <<disk,cached,paired,selected>>
Next == Handover \/ Check \/ Step
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Owned == sent = "none" \/ (sent = "B" /\ selected = "B" /\ paired)
Resumed == (paired /\ disk = "B") => <>(sent = "B")
Settled == <>(state \in {"held","done"})
====
