---- MODULE ProbeStart ----
CONSTANTS Required, KeepEarly
VARIABLES init, probe, waiting, asked
vars == <<init, probe, waiting, asked>>
Init == init = "cold" /\ probe = "idle" /\ waiting = {1, 2} /\ asked = FALSE
Start == /\ init = "cold"
         /\ probe' \in {"running", "rejected"}
         /\ init' = IF Required /\ probe' = "rejected" THEN "blocked" ELSE "starting"
         /\ UNCHANGED <<waiting, asked>>
Finish == /\ init = "starting" /\ init' \in {"ready", "libraryError"}
          /\ UNCHANGED <<probe, waiting, asked>>
\* The early check may run out of time beside the unpacking, so a no from it is only "unsure".
EarlyDone == /\ probe = "running"
             /\ probe' \in {"available", IF KeepEarly THEN "unavailable" ELSE "unsure"}
             /\ UNCHANGED <<init, waiting, asked>>
Demand == /\ init = "ready" /\ waiting # {} /\ probe \in {"rejected", "unsure"}
          /\ probe' = "checking" /\ asked' = TRUE /\ UNCHANGED <<init, waiting>>
Complete == /\ probe = "checking" /\ probe' \in {"available", "unavailable"}
            /\ UNCHANGED <<init, waiting, asked>>
Release(i) == /\ i \in waiting /\ waiting' = waiting \ {i}
              /\ UNCHANGED <<init, probe, asked>>
Cancel == Release(1)
Answer == /\ (init = "libraryError" \/ (init = "ready" /\ probe \in {"available", "unavailable"}))
          /\ \E i \in waiting : Release(i)
Next == Start \/ Finish \/ EarlyDone \/ Complete \/ Demand \/ Cancel \/ Answer \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(Finish) /\ WF_vars(EarlyDone)
        /\ WF_vars(Complete) /\ WF_vars(Demand) /\ WF_vars(Answer)
Optional == init # "blocked"
OnlyAReadDecidesNo == probe = "unavailable" => asked
Progress == <> (waiting = {} /\ probe \notin {"running", "checking"})
====
