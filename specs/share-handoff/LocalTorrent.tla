---- MODULE LocalTorrent ----
CONSTANT CheckOpen
VARIABLES readable, valid, phase
vars == <<readable, valid, phase>>
Init == /\ readable \in BOOLEAN /\ valid \in BOOLEAN /\ phase = "incoming"
Localize == /\ phase = "incoming"
            /\ phase' = IF CheckOpen /\ ~readable THEN "pick" ELSE "parse"
            /\ UNCHANGED <<readable, valid>>
Resolve == /\ phase = "parse"
           /\ phase' = IF readable /\ valid THEN "add" ELSE "invalid"
           /\ UNCHANGED <<readable, valid>>
Next == Localize \/ Resolve \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Localize) /\ WF_vars(Resolve)
PickUnreadable == ~readable => phase # "parse"
Correct == <> (phase = IF ~readable THEN "pick" ELSE IF valid THEN "add" ELSE "invalid")
====
