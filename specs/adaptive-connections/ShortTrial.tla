---------------------------- MODULE ShortTrial ----------------------------
EXTENDS Naturals
CONSTANT Mode
VARIABLES weighted, active, written, valid, pending, timer, gain, safe, cap
vars == <<weighted, active, written, valid, pending, timer, gain, safe, cap>>
Group == {4, 5, 6, 7}
Init == /\ weighted \in BOOLEAN /\ active = TRUE /\ written = {}
        /\ valid = TRUE /\ pending = TRUE /\ timer = TRUE
        /\ gain \in {"flat", "noise", "clear"} /\ safe = TRUE /\ cap = 8
Publish == /\ \E i \in Group: written' = written \cup {i}
           /\ UNCHANGED <<weighted, active, valid, pending, timer, gain, safe, cap>>
Retry == /\ valid' = FALSE
         /\ UNCHANGED <<weighted, active, written, pending, timer, gain, safe, cap>>
Finish == /\ active' = FALSE
          /\ UNCHANGED <<weighted, written, valid, pending, timer, gain, safe, cap>>
Tick == /\ timer' = FALSE
        /\ UNCHANGED <<weighted, active, written, valid, pending, gain, safe, cap>>
Wake == /\ weighted /\ written = Group /\ pending
        /\ pending' = FALSE
        /\ cap' = IF (active \/ Mode = "done") /\ valid /\ (timer \/ Mode = "late")
                      /\ gain = "clear" THEN 16 ELSE cap
        /\ safe' = (cap' = 8 \/ (active /\ valid /\ timer))
        /\ timer' = IF Mode = "lost" THEN FALSE ELSE timer
        /\ UNCHANGED <<weighted, active, written, valid, gain>>
Next == Publish \/ Retry \/ Finish \/ Tick \/ Wake
Spec == Init /\ [][Next]_vars
LiveOnly == safe
Proven == cap = 16 => (weighted /\ written = Group /\ gain = "clear" /\ ~pending)
KeepsTimer == [][(pending /\ ~pending') => timer' = timer]_vars
=============================================================================
