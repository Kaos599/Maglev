-------------------------- MODULE LinkAddBinding --------------------------
CONSTANT Design
VARIABLES kind, interactive, settings, binding, phase, delivered
vars == <<kind, interactive, settings, binding, phase, delivered>>

Init == /\ kind \in {"staged", "picked", "direct"}
        /\ interactive \in BOOLEAN
        /\ settings = "A" /\ binding = "none"
        /\ phase = "new" /\ delivered = "none"

Selected == CASE kind = "staged" -> "A"
              [] kind = "picked" -> "P"
              [] OTHER -> "direct"

Add == /\ phase = "new" /\ phase' = "added"
       /\ binding' = IF kind = "direct" \/ (Design = "interactiveOnly" /\ ~interactive)
                     THEN "none" ELSE Selected
       /\ UNCHANGED <<kind, interactive, settings, delivered>>

ChangeSettings == /\ phase = "added" /\ phase' = "changed"
                  /\ settings' \in {"B", "none"}
                  /\ binding' = IF Design = "unpin" THEN "none" ELSE binding
                  /\ UNCHANGED <<kind, interactive, delivered>>

Publish == /\ phase = "changed" /\ phase' = "done"
           /\ delivered' = CASE kind = "direct" -> "direct"
                            [] binding # "none" -> binding
                            [] kind = "picked" -> "P"
                            [] OTHER -> settings
           /\ UNCHANGED <<kind, interactive, settings, binding>>

Next == Add \/ ChangeSettings \/ Publish \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

OriginalDestination == phase = "done" => delivered = Selected
=============================================================================
