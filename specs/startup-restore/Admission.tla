----------------------------- MODULE Admission -----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES paused, repair, spare, verification, phase, checked, running, imported, marked
vars == <<paused, repair, spare, verification, phase, checked, running, imported, marked>>
Selected == 4
Scanned == 3
Verified == IF verification = "valid" THEN Scanned ELSE 0
Room == Selected - Verified <= spare
Fits == IF Design = "scanned" /\ verification = "checking"
        THEN Selected - Scanned <= spare ELSE Room
Init == /\ paused \in BOOLEAN /\ repair \in BOOLEAN /\ spare \in {0, 1, 4} /\ verification = "checking"
        /\ phase = "deferred" /\ checked = FALSE /\ running = FALSE
        /\ imported = FALSE /\ marked = FALSE
Recover == /\ phase = "deferred" /\ phase' = "installing"
           /\ UNCHANGED <<paused, repair, spare, verification, checked, running, imported, marked>>
Verify == /\ phase = "installing" /\ verification = "checking"
          /\ verification' \in {"invalid", "valid"}
          /\ UNCHANGED <<paused, repair, spare, phase, checked, running, imported, marked>>
Tick == /\ ~paused /\ ~running
        /\ (phase = "ready" \/ (phase = "installing" /\ Design = "early"))
        /\ running' = TRUE
        /\ UNCHANGED <<paused, repair, spare, verification, phase, checked, imported, marked>>
Admit == /\ phase = "installing"
         /\ checked' = (~(paused /\ repair) /\ (paused \/ Design # "skip"))
         /\ phase' = IF paused /\ repair THEN "paused"
                     ELSE IF checked' /\ ~Fits THEN "held" ELSE "ready"
         /\ UNCHANGED <<paused, repair, spare, verification, running, imported, marked>>
Host == /\ repair /\ phase \in {"ready","held","paused"} /\ ~imported
        /\ imported' = (Design = "fresh") /\ marked' = imported'
        /\ running' = running \/ imported'
        /\ UNCHANGED <<paused, repair, spare, verification, phase, checked>>
Resume == /\ paused /\ ~repair /\ phase = "ready" /\ ~running
          /\ running' = TRUE
          /\ UNCHANGED <<paused, repair, spare, verification, phase, checked, imported, marked>>
Next == Verify \/ Recover \/ Tick \/ Admit \/ Host \/ Resume \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Recover) /\ WF_vars(Admit)
Safe == /\ ~imported /\ ~marked /\ ((paused /\ repair) => ~running)
        /\ ((running \/ phase = "ready") => (checked /\ Room))
        /\ (phase = "held" => ~Room)
Settled == <>(phase \in {"held","paused","ready"})
=============================================================================
