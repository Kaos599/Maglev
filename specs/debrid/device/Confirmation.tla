---- MODULE Confirmation ----
EXTENDS Naturals
CONSTANT Design
VARIABLES owner, pending, view, refreshes, stale
vars == <<owner,pending,view,refreshes,stale>>
Init == /\ owner = 1 /\ pending = 0 /\ view = "confirm" /\ refreshes = 0 /\ stale = FALSE
\* The first callback can be delivered twice, even after the busy render.
Press(i) ==
  /\ view = "confirm" /\ pending < 2
  /\ (i = owner \/ Design = "staleRetry")
  /\ (pending = 0 \/ Design = "double")
  /\ pending' = pending + 1 /\ stale' = (i # owner)
  /\ UNCHANGED <<view,owner,refreshes>>
Dismiss ==
  /\ view = "confirm" /\ (pending = 0 \/ Design = "dismiss")
  /\ view' = "closed"
  /\ UNCHANGED <<pending,owner,refreshes,stale>>
Finish(ok) ==
  /\ pending = 1
  /\ pending' = 0 /\ UNCHANGED stale
  /\ view' = IF ok THEN "success" ELSE "confirm"
  /\ owner' = IF ok THEN owner ELSE owner + 1
  /\ refreshes' = IF ok THEN refreshes + 1 ELSE refreshes
Next == (\E i \in 1..owner : Press(i)) \/ Dismiss \/ Finish(TRUE)
        \/ (owner = 1 /\ Finish(FALSE))
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Exclusive == /\ ~stale /\ pending <= 1 /\ (pending = 1 => view = "confirm")
             /\ (refreshes = 1) = (view = "success")
Settled == <>(view # "confirm" /\ pending = 0)
====
