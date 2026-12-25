---------------- MODULE StorageCopy ----------------
EXTENDS Naturals, TLC
CONSTANT Jobs
VARIABLES phase, grant, dest, writes, active
vars == <<phase, grant, dest, writes, active>>
Init == /\ active = {}
        /\ phase = [j \in Jobs |-> "pick"]
        /\ grant = Jobs
        /\ dest = [j \in Jobs |-> "none"]
        /\ writes = [j \in Jobs |-> 0]
Step(j,p) == phase' = [phase EXCEPT ![j] = p]
Local(j,p) == Step(j,p) /\ active' = active \ {j} /\ UNCHANGED <<grant,dest,writes>>
Pick(j) == /\ phase[j] = "pick" /\ j \in grant
           /\ Step(j,"ready") /\ dest' = [dest EXCEPT ![j] = j]
           /\ UNCHANGED <<grant,writes,active>>
Start(j) == /\ phase[j] = "ready" /\ j \in grant
            /\ Local(j,"staged")
Begin(j) == /\ phase[j] = "staged" /\ j \notin active
            /\ active' = active \cup {j} /\ UNCHANGED <<phase,dest,writes,grant>>
Restart == /\ active # {} /\ active' = {} /\ UNCHANGED <<phase,dest,writes,grant>>
Publish(j) == /\ j \in active /\ active' = active \ {j}
               /\ phase[j] = "staged" /\ j \in grant
              /\ Step(j,"done") /\ writes' = [writes EXCEPT ![j] = @ + 1]
              /\ UNCHANGED <<dest,grant>>
Recover(j) == /\ j \in active
              /\ phase[j] = "staged"
              /\ Local(j, IF j \in grant THEN "large" ELSE "retry")
Retry(j) == phase[j] = "retry" /\ j \in grant /\ Local(j,"staged")
Next == \E j \in Jobs :
  \/ Restart \/ Begin(j) \/ Pick(j) \/ Start(j) \/ Publish(j) \/ Recover(j) \/ Retry(j)
  \/ phase[j] = "large" /\ Local(j,"phone")
  \/ phase[j] \in {"pick","ready"} /\ Local(j,"cancel")
  \/ grant' = (IF j \in grant THEN grant \ {j} ELSE grant \cup {j})
     /\ UNCHANGED <<phase,dest,writes,active>>
Spec == Init /\ [][Next]_vars /\ \A j \in Jobs : WF_vars(Begin(j)) /\ SF_vars(Publish(j)) /\ WF_vars(Retry(j))
Bound == \A j \in Jobs : phase[j] \in {"ready","staged","retry","large","phone","done"} => dest[j] = j
Once == \A j \in Jobs : writes[j] = IF phase[j] = "done" THEN 1 ELSE 0
Preserve == \A j \in Jobs : [](phase[j] \in {"staged","retry","large"} => [] (phase[j] \notin {"pick","ready","cancel"}))
Progress == \A j \in Jobs : (<>[](j \in grant)) => (phase[j] = "staged" ~> phase[j] \in {"done","large","phone"})
====================================================
