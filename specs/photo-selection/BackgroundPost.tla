----------------------- MODULE BackgroundPost -----------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES unknown, phase, entries, omitted, warning
vars == <<unknown, phase, entries, omitted, warning>>
Items == {1,2,3,4}
Init == /\ unknown \in SUBSET {2,4}
        /\ phase = "job" /\ entries = {} /\ omitted = 0 /\ warning = FALSE
HandOff == /\ phase = "job"
           /\ entries' = IF Design = "unsafe" THEN Items ELSE Items \ unknown
           /\ omitted' = IF Design = "silent" THEN 0 ELSE Cardinality(unknown)
           /\ phase' \in {"paused","running"} /\ UNCHANGED warning
Resume == /\ phase = "paused" /\ phase' = "running"
          /\ UNCHANGED <<entries,omitted,warning>>
Finish == /\ phase = "running" /\ phase' = "ended"
          /\ warning' = (omitted > 0 /\ Design # "allAdded")
          /\ UNCHANGED <<entries,omitted>>
Reload == /\ phase \in {"paused","running","ended"}
          /\ omitted' = IF Design = "forget" THEN 0 ELSE omitted
          /\ UNCHANGED <<entries,phase,warning>>
Cancel == /\ phase \in {"job","running","paused"} /\ phase' = "cancelled"
          /\ UNCHANGED <<entries,omitted,warning>>
Next == /\ UNCHANGED unknown
        /\ (HandOff \/ Resume \/ Finish \/ Reload \/ Cancel \/ (phase = "cancelled" /\ UNCHANGED vars))
Spec == Init /\ [][Next]_vars /\ WF_vars(HandOff /\ UNCHANGED unknown) /\ WF_vars(Finish /\ UNCHANGED unknown)
Exact == phase \in {"paused","running","ended"} =>
         entries = Items \ unknown /\ omitted = Cardinality(unknown)
Visible == warning = (phase = "ended" /\ unknown # {})
Settles == <>(phase \in {"paused","ended","cancelled"})
=====================================================================
