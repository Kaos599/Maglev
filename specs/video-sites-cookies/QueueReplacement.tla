----------------------- MODULE QueueReplacement -----------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES state, debt, visible, started, warned, outcome
vars == <<state, debt, visible, started, warned, outcome>>
Init == /\ state \in {"paused","undone","stopped","done","full"}
        /\ outcome = "none" /\ debt \in BOOLEAN /\ visible = TRUE /\ started = FALSE /\ warned = FALSE
Eligible == state = "stopped" /\ ~debt
Replace == /\ visible /\ ~started /\ (Eligible \/ Broken = "unsafe")
           /\ started' = TRUE /\ UNCHANGED <<state, debt, visible, warned, outcome>>
Refused == /\ started /\ visible /\ warned' = (Broken # "silent")
           /\ visible' = FALSE /\ UNCHANGED <<state, debt, started, outcome>>
Absent == /\ visible /\ ~started /\ visible' = (Broken = "stale")
          /\ outcome' = "missing" /\ UNCHANGED <<state, debt, started, warned>>
ReadFails == /\ visible /\ ~started /\ visible' = (Broken # "lost")
             /\ outcome' = "unknown" /\ UNCHANGED <<state, debt, started, warned>>
Next == Replace \/ Refused \/ Absent \/ ReadFails
Spec == Init /\ [][Next]_vars
OnlyStopped == started => Eligible
ReportRefusal == started /\ ~visible => warned
ClearMissing == [][Absent => ~visible']_vars
KeepUnknown == [][ReadFails => visible']_vars
=======================================================================
