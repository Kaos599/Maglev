------------------------- MODULE RestoreLifetime -------------------------
CONSTANT Broken
VARIABLES row, receipt, checked, stale
vars == <<row, receipt, checked, stale>>
Init == /\ row = "original" /\ receipt \in {"original", "unknown"}
        /\ checked = FALSE /\ stale = FALSE
Preflight == /\ checked' = (receipt = row)
             /\ UNCHANGED <<row, receipt, stale>>
Again == /\ row' = "replacement"
         /\ UNCHANGED <<checked, receipt, stale>>
Admit == /\ (receipt = row \/ Broken = "id" \/ (Broken = "snapshot" /\ checked))
         /\ stale' = (receipt # row)
         /\ UNCHANGED <<row, receipt, checked>>
Spec == Init /\ [][Preflight \/ Again \/ Admit]_vars
ExactLifetime == ~stale
=========================================================================
