---- MODULE ProbeStart ----
CONSTANT Required
VARIABLES init, probe, waiting
vars == <<init, probe, waiting>>
Init == init = "cold" /\ probe = "idle" /\ waiting = {1, 2}
Start == /\ init = "cold"
         /\ probe' \in {"running", "rejected"}
         /\ init' = IF Required /\ probe' = "rejected" THEN "blocked" ELSE "starting"
         /\ UNCHANGED waiting
Finish == /\ init = "starting" /\ init' \in {"ready", "libraryError"}
          /\ UNCHANGED <<probe, waiting>>
Demand == /\ init = "ready" /\ waiting # {} /\ probe = "rejected"
          /\ probe' = "running" /\ UNCHANGED <<init, waiting>>
Complete == /\ probe = "running" /\ probe' \in {"available", "unavailable"}
            /\ UNCHANGED <<init, waiting>>
Release(i) == /\ i \in waiting /\ waiting' = waiting \ {i}
              /\ UNCHANGED <<init, probe>>
Cancel == Release(1)
Answer == /\ (init = "libraryError" \/ (init = "ready" /\ probe \in {"available", "unavailable"}))
          /\ \E i \in waiting : Release(i)
Next == Start \/ Finish \/ Complete \/ Demand \/ Cancel \/ Answer \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(Finish)
        /\ WF_vars(Complete) /\ WF_vars(Demand) /\ WF_vars(Answer)
Optional == init # "blocked"
Progress == <> (waiting = {} /\ probe # "running")
====
