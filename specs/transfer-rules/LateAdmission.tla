-------------------------- MODULE LateAdmission --------------------------
EXTENDS Naturals

CONSTANT DESIGN
VARIABLES state, kind, room, savedNeed, checkpoint
vars == <<state, kind, room, savedNeed, checkpoint>>

\* Room is the tighter local or destination budget after reserve, hysteresis
\* and other writers. A known length can reuse a prefix. Chunked restarts
\* need their first chunk in full and still have no known file size.
Need == IF kind = "chunk" THEN 2 ELSE 3
Init ==
  /\ state = "resolving"
  /\ kind \in {"chunk", "whole", "stream"}
  /\ room \in 0..4
  /\ savedNeed = 0
  /\ checkpoint = "original"

Learn ==
  /\ state = "resolving"
  /\ IF room >= Need
     THEN /\ state' = "writing"
          /\ checkpoint' = "reset"
          /\ savedNeed' = 0
     ELSE /\ state' = "held"
          /\ checkpoint' = "original"
          /\ savedNeed' = IF DESIGN = "dropChunk" /\ kind = "chunk" THEN 0 ELSE Need
  /\ UNCHANGED <<kind, room>>

Poll ==
  /\ state = "held"
  /\ state' = IF room >= savedNeed THEN "retry" ELSE "held"
  /\ UNCHANGED <<kind, room, savedNeed, checkpoint>>

FreeSpace ==
  /\ state = "held" /\ room < 4
  /\ room' = room + 1
  /\ UNCHANGED <<state, kind, savedNeed, checkpoint>>

Next == Learn \/ Poll \/ FreeSpace \/ (state \in {"retry", "writing"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

NoEarlyRelease == state \in {"retry", "writing"} => room >= Need
KeepPrefix == state # "writing" => checkpoint = "original"
===========================================================================
