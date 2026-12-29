---- MODULE Schedule ----
EXTENDS Naturals
CONSTANT Serialize
VARIABLES desired, registered, pending, queue, clicks
vars == <<desired, registered, pending, queue, clicks>>

Init == /\ desired = TRUE /\ registered = TRUE /\ pending = {}
        /\ queue = 0 /\ clicks = 0

Toggle == /\ clicks < 3 /\ clicks' = clicks + 1
          /\ desired' = ~desired /\ queue' = queue + 1
          /\ UNCHANGED <<registered, pending>>

Begin == /\ queue > 0 /\ (~Serialize \/ pending = {})
         /\ queue' = queue - 1 /\ pending' = pending \cup {desired}
         /\ UNCHANGED <<desired, registered, clicks>>

Finish(job) == /\ job \in pending /\ registered' = job
               /\ pending' = pending \ {job}
               /\ UNCHANGED <<desired, queue, clicks>>

Next == Toggle \/ Begin \/ (\E job \in pending: Finish(job))
Spec == Init /\ [][Next]_vars
LatestWins == (queue = 0 /\ pending = {}) => desired = registered
====
