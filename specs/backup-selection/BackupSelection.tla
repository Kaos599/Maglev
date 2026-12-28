------------------------- MODULE BackupSelection -------------------------
EXTENDS FiniteSets
CONSTANTS Parts, History, Broken
VARIABLES selected, exported, chosen, restored, existing, touched
vars == <<selected, exported, chosen, restored, existing, touched>>
Init == /\ selected = {} /\ exported = {} /\ chosen = {} /\ restored = {}
        /\ existing = {"local"} /\ touched = FALSE
Export(s) == /\ ~touched /\ s \subseteq Parts
             /\ selected' = s /\ exported' = IF Broken = "export" THEN Parts ELSE s
             /\ touched' = TRUE /\ UNCHANGED <<chosen, restored, existing>>
Restore(r) == /\ touched /\ r \subseteq Parts
              /\ chosen' = r /\ restored' = IF Broken = "restore" THEN exported ELSE exported \cap r
              /\ UNCHANGED <<selected, exported, existing, touched>>
Next == (\E s \in SUBSET Parts : Export(s)) \/ (\E r \in SUBSET Parts : Restore(r)) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
ExportOnlySelected == exported \subseteq selected
RestoreOnlyChosen == restored \subseteq chosen
HistoryNeedsBoth == History \in restored => History \in selected /\ History \in chosen
ExistingSurvives == existing = {"local"}
=============================================================================
