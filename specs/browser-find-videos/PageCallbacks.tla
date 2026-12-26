---------------------------- MODULE PageCallbacks ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES target, route, old, current, stopped, effect, overwritten
vars == <<target, route, old, current, stopped, effect, overwritten>>
\* B is the final main frame (including a redirect). A may deliver one
\* terminal callback late. History H belongs to B without a page start.
Init == /\ target = "B" /\ route = "B"
        /\ old \in {"error", "commit", "finish", "history", "blocked", "reloadBlock"}
        /\ current \in {"error", "commit", "finish", "blocked"}
        /\ stopped = FALSE /\ effect = "none" /\ overwritten = FALSE
History == /\ ~stopped /\ route = "B" /\ route' = "H"
           /\ UNCHANGED <<target, old, current, stopped, effect, overwritten>>
Stop == /\ ~stopped /\ stopped' = TRUE
        /\ UNCHANGED <<target, route, old, current, effect, overwritten>>
Accept(a, kind, sameVisit) ==
  IF Design = "viewOnly" THEN TRUE
  ELSE /\ ~stopped
       /\ (kind # "blocked" \/ sameVisit \/ Design = "addressOnly")
       /\ IF kind = "history" THEN a = route
          ELSE a = route \/ (Design # "routeOnly" /\ a = target)
Late == /\ old # "none" /\ old' = "none"
        /\ overwritten' = IF old = "reloadBlock" THEN Accept("B", "blocked", FALSE)
                           ELSE Accept("A", old, FALSE)
        /\ UNCHANGED <<target, route, current, stopped, effect>>
Deliver == /\ current # "none" /\ current' = "none"
           /\ effect' = IF Accept("B", current, TRUE) THEN current ELSE effect
           /\ UNCHANGED <<target, route, old, stopped, overwritten>>
Next == History \/ Stop \/ Late \/ Deliver \/ (old = "none" /\ current = "none" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Deliver) /\ WF_vars(Late)
Isolated == ~overwritten
Accepted == current = "none" /\ ~stopped => effect # "none"
Settled == <>(current = "none" /\ old = "none")
=============================================================================
