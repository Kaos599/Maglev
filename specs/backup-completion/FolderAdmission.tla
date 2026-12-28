---------------------------- MODULE FolderAdmission ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES first, fallback, phase, choice, accepted, reported
vars == <<first, fallback, phase, choice, accepted, reported>>
Init == /\ first \in {"local", "eligible", "unavailable"}
        /\ fallback \in BOOLEAN
        /\ phase = "first" /\ choice = "none"
        /\ accepted = FALSE /\ reported = 0
First == /\ phase = "first" /\ phase' = "second"
         /\ choice' = IF first = "unavailable" /\ Broken # "early" THEN "none" ELSE "mp3"
         /\ UNCHANGED <<first, fallback, accepted, reported>>
Second == /\ phase = "second" /\ phase' = "planned"
          /\ choice' = IF choice = "none" THEN "opus" ELSE choice
          /\ UNCHANGED <<first, fallback, accepted, reported>>
Answer(ok) == /\ phase = "planned" /\ phase' = "done"
              /\ accepted' = (first # "local" /\ ok)
              /\ reported' = IF fallback /\ (accepted' \/ Broken = "planned") THEN 1 ELSE 0
              /\ UNCHANGED <<first, fallback, choice>>
Spec == Init /\ [][First \/ Second \/ Answer(TRUE) \/ Answer(FALSE)]_vars
FirstEligible == phase \in {"planned", "done"} => choice = (IF first = "unavailable" THEN "opus" ELSE "mp3")
AcceptedOnly == reported = (IF accepted /\ fallback THEN 1 ELSE 0)
================================================================================
