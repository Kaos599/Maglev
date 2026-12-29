------------------------- MODULE DefaultSelection -------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES chosen, available, actual, phase, saved
vars == <<chosen, available, actual, phase, saved>>
Init == /\ chosen = "en" /\ available = {"en", "fr"}
        /\ actual = "none" /\ phase = "chosen" /\ saved = TRUE
Change == /\ phase \in {"chosen", "stopped"}
          /\ available' \in {{"en", "fr"}, {"fr"}, {"en", "fr", "duplicate"}}
          /\ UNCHANGED <<chosen, actual, phase, saved>>
Attempt == /\ phase \in {"chosen", "stopped"}
           /\ IF chosen \in available /\ "duplicate" \notin available
                THEN /\ phase' = "running" /\ actual' = chosen
                ELSE IF Design = "fallback"
                     THEN /\ phase' = "running" /\ actual' = "fr"
                     ELSE /\ phase' = "error" /\ actual' = "none"
           /\ UNCHANGED <<chosen, available, saved>>
Stop == /\ phase = "running" /\ phase' = "stopped"
        /\ UNCHANGED <<chosen, available, actual, saved>>
Done == /\ phase = "error" /\ UNCHANGED vars
Next == Change \/ Attempt \/ Stop \/ Done
Spec == Init /\ [][Next]_vars
SelectedDefault == phase = "running" => actual = chosen
BytesPreserved == saved
=============================================================================
