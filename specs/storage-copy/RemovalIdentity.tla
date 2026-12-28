---- MODULE RemovalIdentity ----
CONSTANT Design
VARIABLES target, confirmation, state, expired, cancelled, deleted
vars == <<target, confirmation, state, expired, cancelled, deleted>>

Init == /\ target = "original"
        /\ confirmation = IF Design = "late" THEN "none" ELSE target
        /\ state = "dispatched" /\ expired = FALSE /\ cancelled = FALSE
        /\ deleted = "none"

Replace == /\ state \in {"dispatched", "waiting", "ready"}
           /\ target = "original" /\ target' = "replacement"
           /\ UNCHANGED <<confirmation, state, expired, cancelled, deleted>>

Begin == /\ state = "dispatched" /\ state' \in {"waiting", "ready"}
         /\ confirmation' = IF confirmation = "none" THEN target ELSE confirmation
         /\ UNCHANGED <<target, expired, cancelled, deleted>>

Release == /\ state = "waiting" /\ state' = "ready"
           /\ UNCHANGED <<target, confirmation, expired, cancelled, deleted>>

Expire == /\ state \in {"dispatched", "waiting", "ready"} /\ ~expired
          /\ expired' = TRUE /\ UNCHANGED <<target, confirmation, state, cancelled, deleted>>

Cancel == /\ state \in {"dispatched", "waiting", "ready"} /\ ~cancelled
          /\ cancelled' = TRUE /\ UNCHANGED <<target, confirmation, state, expired, deleted>>

RefuseWait == /\ state = "waiting" /\ (expired \/ cancelled)
              /\ state' = "refused" /\ UNCHANGED <<target, confirmation, expired, cancelled, deleted>>

Admit == /\ state = "ready"
         /\ IF (target = confirmation \/ Design = "replaced") /\
               ((~expired /\ ~cancelled) \/ Design = "unchecked")
               THEN state' = "done" /\ deleted' = target
               ELSE state' = "refused" /\ deleted' = deleted
         /\ UNCHANGED <<target, confirmation, expired, cancelled>>

Next == Replace \/ Begin \/ Release \/ Expire \/ Cancel \/ RefuseWait \/ Admit
Spec == Init /\ [][Next]_vars
             /\ WF_vars(Begin) /\ WF_vars(Expire) /\ WF_vars(RefuseWait) /\ WF_vars(Admit)

OriginalOnly == deleted # "replacement"
AdmittedInTime == state = "done" => ~expired /\ ~cancelled
Completes == <>(state \in {"refused","done"})
====
