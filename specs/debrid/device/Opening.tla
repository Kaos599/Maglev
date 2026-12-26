---- MODULE Opening ----
CONSTANT Design
VARIABLES view, queued, active
vars == <<view, queued, active>>
\* One pending submission from the first opening. A later opening belongs to B.
Init == /\ view = "first" /\ queued = TRUE /\ active = FALSE
Dispatch ==
  /\ queued /\ queued' = FALSE
  /\ active' = (view = "first" \/ (view = "closed" /\ Design = "afterClose")
                                \/ (view = "second" /\ Design = "afterReopen"))
  /\ UNCHANGED <<view>>
Close ==
  /\ view = "first" /\ view' = "closed" /\ active' = FALSE
  /\ UNCHANGED queued
Reopen ==
  /\ view = "closed" /\ view' = "second"
  /\ UNCHANGED <<queued,active>>
Refresh ==
  /\ view = "first" /\ view' = "connected"
  /\ active' = (active /\ Design = "dropOwner")
  /\ UNCHANGED <<queued>>
Complete ==
  /\ active /\ active' = FALSE
  /\ view' = "saved" /\ UNCHANGED queued
Next == Dispatch \/ Close \/ Reopen \/ Refresh \/ Complete
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Owner == active => view = "first"
Settled == <>(~queued /\ ~active)
====
