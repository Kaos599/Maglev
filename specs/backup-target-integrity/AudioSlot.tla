----------------------------- MODULE AudioSlot -----------------------------
EXTENDS FiniteSets
CONSTANT Broken
VARIABLES accepted, rejected, done
vars == <<accepted, rejected, done>>

Init == /\ accepted = {} /\ rejected = {} /\ done = FALSE

Restore == /\ ~done
           /\ accepted' = IF Broken = "twoFormats" THEN {1, 2} ELSE {1}
           /\ rejected' = IF Broken = "silent" \/ Broken = "twoFormats" THEN {} ELSE {2}
           /\ done' = TRUE

Spec == Init /\ [][Restore \/ (done /\ UNCHANGED vars)]_vars
FirstFitsSlot == done => accepted = {1}
BothAccounted == done => (accepted \cup rejected) = {1, 2}
=============================================================================
