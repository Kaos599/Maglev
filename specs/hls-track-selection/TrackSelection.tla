----------------------- MODULE TrackSelection -----------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Design
Variants == {"vA", "vB"}
Audios == {"aA", "aB"}
Missing == "missing"
VARIABLES variants, audios, chosenV, chosenA, phase, actualV, actualA
vars == <<variants, audios, chosenV, chosenA, phase, actualV, actualA>>
Range(s) == {s[i] : i \in DOMAIN s}
Init == /\ variants = <<"vA", "vB">> /\ audios = <<"aA", "aB">>
        /\ chosenV = "vA" /\ chosenA = "aA"
        /\ phase = "chosen" /\ actualV = Missing /\ actualA = Missing
Change == /\ phase \in {"chosen", "stopped"}
          /\ variants' \in {<<"vA", "vB">>, <<"vB", "vA">>, <<"vB">>}
          /\ audios' \in {<<"aA", "aB">>, <<"aB", "aA">>, <<"aB">>}
          /\ UNCHANGED <<chosenV, chosenA, phase, actualV, actualA>>
Attempt == /\ phase \in {"chosen", "stopped"}
           /\ IF Design = "positional"
                THEN /\ actualV' = variants[1] /\ actualA' = audios[1]
                     /\ phase' = "running"
                ELSE IF Design = "fallback" /\ chosenV \in Range(variants) /\ chosenA \notin Range(audios)
                     THEN /\ actualV' = chosenV /\ actualA' = audios[1] /\ phase' = "running"
                     ELSE IF chosenV \in Range(variants) /\ chosenA \in Range(audios)
                     THEN /\ actualV' = chosenV /\ actualA' = chosenA /\ phase' = "running"
                     ELSE /\ actualV' = Missing /\ actualA' = Missing /\ phase' = "error"
           /\ UNCHANGED <<variants, audios, chosenV, chosenA>>
Stop == /\ phase = "running" /\ phase' = "stopped"
        /\ UNCHANGED <<variants, audios, chosenV, chosenA, actualV, actualA>>
Done == /\ phase = "error" /\ UNCHANGED vars
Next == Change \/ Attempt \/ Stop \/ Done
Spec == Init /\ [][Next]_vars
SelectedTracks == phase = "running" => actualV = chosenV /\ actualA = chosenA
=============================================================================
