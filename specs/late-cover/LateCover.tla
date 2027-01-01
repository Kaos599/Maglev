-------------------- MODULE LateCover --------------------
EXTENDS Naturals
VARIABLES phase, same, attempts, tagged
vars == <<phase, same, attempts, tagged>>
Init == /\ phase = "queued" /\ same = TRUE /\ attempts = 0 /\ tagged = FALSE
Change == /\ phase # "done" /\ same /\ same' = FALSE
          /\ UNCHANGED <<phase, attempts, tagged>>
Prepare == /\ phase = "queued" /\ same /\ attempts < 3
           /\ phase' = "copy" /\ attempts' = attempts + 1
           /\ UNCHANGED <<same, tagged>>
Interrupt == /\ phase = "copy" /\ phase' = "queued"
             /\ UNCHANGED <<same, attempts, tagged>>
Publish == /\ phase = "copy" /\ same /\ phase' = "done" /\ tagged' = TRUE
           /\ UNCHANGED <<same, attempts>>
Stop == /\ phase' = "done" /\ UNCHANGED <<same, attempts, tagged>>
Spec == Init /\ [][Change \/ Prepare \/ Interrupt \/ Publish \/ Stop]_vars
OnlyOriginal == tagged => same /\ phase = "done"
Bounded == attempts <= 3
============================================================
