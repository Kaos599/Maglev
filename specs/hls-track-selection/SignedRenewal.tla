------------------------- MODULE SignedRenewal -------------------------
CONSTANT Design
VARIABLES video, audio, phase, prefix
vars == <<video, audio, phase, prefix>>
Changes == {"exact", "signed", "unscoped", "duplicate", "otherResource", "otherPresentation"}
Init == /\ phase = "selected" /\ prefix = "unchecked"
        /\ video = "exact" /\ audio = "exact"
Refresh == /\ phase = "selected"
           /\ video' \in Changes /\ audio' \in Changes
           /\ phase' = "inspected" /\ UNCHANGED prefix
Matches(track) == track \in {"exact", "signed"} \/ Design = "bandwidth"
Resume == /\ phase = "inspected"
          /\ prefix' \in {"same", "changed"}
          /\ phase' = IF Matches(video) /\ Matches(audio) /\ prefix' = "same"
                         THEN "appending" ELSE "stopped"
          /\ UNCHANGED <<video, audio>>
Done == /\ phase \in {"appending", "stopped"} /\ UNCHANGED vars
Next == Refresh \/ Resume \/ Done
Spec == Init /\ [][Next]_vars
SameSelection == phase = "appending" =>
                  /\ {video, audio} \subseteq {"exact", "signed"}
                  /\ prefix = "same"
ValidRenewal == (phase = "stopped" /\ prefix = "same") =>
                ~( {video, audio} \subseteq {"exact", "signed"} )
=============================================================================
