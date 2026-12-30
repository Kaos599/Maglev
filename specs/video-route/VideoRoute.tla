---- MODULE VideoRoute ----
VARIABLES route, running, cache, holder, delivered
vars == <<route, running, cache, holder, delivered>>
Routes == {"direct", "A", "B"}
Init == /\ route = "direct" /\ running = {} /\ cache = {}
        /\ holder = "none" /\ delivered = "none"
Switch == /\ route' \in Routes /\ delivered' = "none"
          /\ UNCHANGED <<running, cache, holder>>
Read(fresh) ==
    /\ IF ~fresh /\ route \in cache
          THEN /\ delivered' = route /\ UNCHANGED running
          ELSE /\ running' = running \cup {route} /\ UNCHANGED delivered
    /\ UNCHANGED <<route, cache, holder>>
Finish == \E r \in running :
    /\ running' = running \ {r} /\ holder' = r
    /\ cache' = cache \cup {r} /\ UNCHANGED <<route, delivered>>
Handoff == /\ holder = route /\ delivered' = holder
           /\ UNCHANGED <<route, running, cache, holder>>
\* A read-ahead answer or a job waiting for a cover can become stale before admission.
Repeat == /\ holder \in Routes /\ holder # route
          /\ holder' = "none" /\ running' = running \cup {route}
          /\ UNCHANGED <<route, cache, delivered>>
Spec == Init /\ [][Switch \/ Read(TRUE) \/ Read(FALSE) \/ Finish \/ Handoff \/ Repeat]_vars
Safe == delivered \in {"none", route}
====
