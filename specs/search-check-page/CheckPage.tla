--------------------------- MODULE CheckPage ---------------------------
EXTENDS Naturals
VARIABLES phase, checks
vars == <<phase, checks>>
Init == phase = "loading" /\ checks = 0
Report ==
  /\ phase = "loading"
  /\ checks' = checks + 1
  /\ phase' = IF checks' = 4 THEN "stopped" ELSE "loading"
Normal == phase = "loading" /\ checks' = 0 /\ UNCHANGED phase
Timeout == phase = "loading" /\ phase' = "stopped" /\ UNCHANGED checks
Pass == phase = "loading" /\ checks = 0 /\ phase' = "solved" /\ UNCHANGED checks
Retry == phase = "stopped" /\ phase' = "loading" /\ checks' = 0
Leave == phase' = "closed" /\ UNCHANGED checks
Next == Report \/ Normal \/ Timeout \/ Pass \/ Retry \/ Leave
Spec == Init /\ [][Next]_vars
TypeOK == phase \in {"loading", "stopped", "closed", "solved"} /\ checks \in 0..4
Bounded == phase = "loading" => checks < 4
NoLatePass == [][phase = "stopped" => phase' # "solved"]_vars
=============================================================================
