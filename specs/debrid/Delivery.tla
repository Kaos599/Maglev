---- MODULE Delivery ----
CONSTANT DESIGN
VARIABLES job, alwaysWait, approved, kind, owned, deleted, staged, duplicate
vars == <<job, alwaysWait, approved, kind, owned, deleted, staged, duplicate>>
\* A second bounded run changes policy and identity within ONE job.
\* The first request is in flight with Fetch enabled and no explicit approval.
\* "owned" is a local belief, "kind" the actual identity at the service.
DeliveryInit ==
  /\ job = "sent" /\ alwaysWait = TRUE /\ approved = FALSE /\ kind = "pmNew"
  /\ owned = FALSE /\ deleted = FALSE /\ staged \in BOOLEAN /\ duplicate \in BOOLEAN
DeliveryStep ==
  /\ UNCHANGED <<staged, duplicate>>
  /\ CASE job = "sent" ->
            /\ alwaysWait' \in BOOLEAN
            /\ job' = IF alwaysWait' THEN "list" ELSE "dropping"
            /\ owned' = TRUE /\ UNCHANGED <<approved, kind, deleted>>
       [] job = "dropping" ->
            /\ job' = "ask" /\ owned' = (DESIGN = "stale")
            /\ UNCHANGED <<alwaysWait, approved, kind, deleted>>
       [] job = "ask" ->
            /\ job' = "approved" /\ approved' = TRUE
            /\ UNCHANGED <<alwaysWait, owned, kind, deleted>>
       [] job = "approved" ->
            /\ job' = "list" /\ kind' \in {"pmNew", "pmExisting"}
            /\ owned' = (kind' = "pmNew" \/ (DESIGN = "stale" /\ owned))
            /\ UNCHANGED <<alwaysWait, approved, deleted>>
       [] job = "list" ->
            /\ job' \in {"cancel", IF duplicate /\ DESIGN # "collapse" THEN "failed" ELSE "child"}
            /\ UNCHANGED <<alwaysWait, approved, kind, owned, deleted>>
       [] job = "child" ->
            /\ job' = "finished"
            /\ UNCHANGED <<alwaysWait, approved, kind, owned, deleted>>
       [] job = "failed" ->
            /\ job' = "cancel"
            /\ UNCHANGED <<alwaysWait, approved, kind, owned, deleted>>
       [] job \in {"cancel","finished"} ->
            /\ job' = IF job = "cancel" THEN "cancelled" ELSE "end"
            /\ deleted' = (owned /\ ~duplicate /\ (job = "cancel" \/ ~staged \/ DESIGN = "early"))
            /\ UNCHANGED <<alwaysWait, approved, kind, owned>>
       [] OTHER -> FALSE
DeliveryEnd == job \in {"end","cancelled"}
DeliveryNext == DeliveryStep \/ (DeliveryEnd /\ UNCHANGED vars)
DeliverySpec == DeliveryInit /\ [][DeliveryNext]_vars /\ WF_vars(DeliveryStep)
CurrentOwner == kind = "pmExisting" => ~deleted
DistinctKeys == duplicate => job # "child" /\ ~deleted
DeliveredFirst == job = "end" /\ staged => ~deleted
DeliveryProgress == <>DeliveryEnd
=============================================================================
