----------------------------- MODULE WholeRequest -----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES stage, kept
vars == <<stage, kept>>
Init == /\ stage = 0 /\ kept = {}
Next ==
  /\ stage < 2
  /\ IF stage = 0 THEN
       kept' = IF Design = "keepAll" THEN kept \cup {"piece"} ELSE kept
     ELSE
       kept' = IF Design = "dropWhole" THEN kept ELSE kept \cup {"whole"}
  /\ stage' = stage + 1
Spec == Init /\ [][Next]_vars
WholeKept == stage = 2 => "whole" \in kept
PieceExcluded == "piece" \notin kept
===============================================================================
