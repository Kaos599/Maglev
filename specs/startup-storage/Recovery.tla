--------------------------- MODULE Recovery ---------------------------
EXTENDS Integers
CONSTANT Design
VARIABLES generation, pending, cached, emitted, command, gallery
vars == <<generation, pending, cached, emitted, command, gallery>>
Init == /\ generation = 0 /\ pending = {0} /\ cached = -1 /\ emitted = -1
        /\ command = "idle" /\ gallery = "blocked"
Select == /\ command = "idle" /\ generation < 2
          /\ generation' = generation + 1 /\ command' = "selected"
          /\ cached' = -1 /\ emitted' = -1 /\ UNCHANGED <<pending, gallery>>
Recover == /\ command = "selected"
           /\ Design # "monitor" \/ gallery = "released"
           /\ pending' = pending \cup {generation} /\ command' = "idle"
           /\ UNCHANGED <<generation, cached, emitted, gallery>>
Release == /\ gallery = "blocked" /\ gallery' = "released"
           /\ UNCHANGED <<generation, pending, cached, emitted, command>>
Finish == \E g \in pending :
          /\ pending' = pending \ {g}
          /\ LET accept == g = generation \/ Design = "late"
                           \/ (Design = "uri" /\ g = 0 /\ generation = 2)
             IN /\ cached' = IF accept THEN g ELSE cached
                /\ emitted' = IF accept THEN g ELSE emitted
          /\ UNCHANGED <<generation, command, gallery>>
Next == Select \/ Recover \/ Release \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Recover) /\ WF_vars(Finish)
Current == cached \in {-1, generation} /\ emitted = cached
Responsive == (command = "selected") ~> (command = "idle")
Settled == (generation = 2) ~> (emitted = 2)
=======================================================================
