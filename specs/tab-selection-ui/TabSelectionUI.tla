-------------------------- MODULE TabSelectionUI --------------------------
CONSTANT DESIGN
VARIABLES scope, live, picked, phase
vars == <<scope, live, picked, phase>>
Group == {"A","B"}
Normal == Group \cup {"loose"}
Private == {"incognito"}
All == Normal \cup Private \cup {"login"}
Candidates == (live \cap scope) \ {"login"}
Kind == IF picked \cap Private # {} THEN Private ELSE Normal
Init == /\ scope \in {Group, All} /\ live = All /\ phase = "pick" /\ picked = {}
Toggle == /\ phase = "pick"
          /\ \E t \in Candidates:
               /\ picked = {} \/ t \in Kind
               /\ picked' = IF t \in picked THEN picked \ {t} ELSE picked \cup {t}
          /\ UNCHANGED <<scope,live,phase>>
PickAll == /\ phase = "pick"
           /\ LET eligible == IF DESIGN = "mixed" THEN Candidates ELSE Candidates \cap Kind
              IN picked' = IF picked = eligible THEN {} ELSE eligible
           /\ UNCHANGED <<scope,live,phase>>
Review == /\ phase = "pick" /\ picked # {}
          /\ phase' = "target" /\ UNCHANGED <<scope,live,picked>>
Changed == /\ phase # "done"
           /\ \E t \in live:
             /\ live' = live \ {t}
             /\ picked' = IF t \in picked THEN {} ELSE picked
             /\ phase' = IF t \in picked THEN "pick" ELSE phase
           /\ UNCHANGED scope
Act == /\ phase # "done" /\ picked # {}
       /\ phase' = "done" /\ UNCHANGED <<scope, live, picked>>
Cancel == /\ phase # "done"
          /\ phase' = "done" /\ picked' = {} /\ UNCHANGED <<scope, live>>
Next == Toggle \/ PickAll \/ Review \/ Changed \/ Act \/ Cancel \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
OneKind == picked \subseteq Kind
Eligible == picked \subseteq Candidates
Ready == phase = "target" => picked # {}
=============================================================================
