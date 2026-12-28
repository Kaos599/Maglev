---- MODULE Admission ----
EXTENDS TLC
CONSTANTS RequireExactFolder, PreserveDuplicate
VARIABLES present, changed, phase, savedFolder, exact
vars == <<present, changed, phase, savedFolder, exact>>
Init == /\ present = FALSE /\ changed = FALSE /\ phase = "planned"
        /\ savedFolder \in BOOLEAN /\ exact = FALSE
ConcurrentAdd == /\ phase = "planned" /\ ~present
                 /\ present' = TRUE
                 /\ UNCHANGED <<changed, phase, savedFolder, exact>>
Admit == /\ phase = "planned"
         /\ IF present
               THEN /\ phase' = "skipped"
                    /\ changed' = ~PreserveDuplicate
                    /\ UNCHANGED <<present, exact>>
               ELSE /\ phase' = "pending" /\ present' = TRUE
                    /\ exact' = (savedFolder /\ RequireExactFolder)
                    /\ UNCHANGED changed
         /\ UNCHANGED savedFolder
Advance == /\ phase \in {"pending", "restarted"}
           /\ phase' = IF phase = "pending" THEN "restarted" ELSE "installed"
           /\ UNCHANGED <<present, changed, savedFolder, exact>>
Next == ConcurrentAdd \/ Admit \/ Advance
Spec == Init /\ [][Next]_vars
DuplicateUnchanged == phase = "skipped" => ~changed
FolderPreserved == phase \in {"pending", "restarted", "installed"} => exact = savedFolder
====
