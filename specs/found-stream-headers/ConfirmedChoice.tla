------------------------- MODULE ConfirmedChoice -------------------------
EXTENDS Naturals
VARIABLES saved, pick, sent, phase
vars == <<saved, pick, sent, phase>>
Choices == {"default", "video", "audio"}
Init == /\ saved \in Choices /\ pick = "unset" /\ sent = "unset" /\ phase = "ready"
Choose == /\ phase = "ready" /\ pick' \in Choices \cup {"missing sound"} /\ UNCHANGED <<saved, sent, phase>>
Submit == /\ phase = "ready" /\ pick # "missing sound" /\ sent' = pick /\ phase' = "headers" /\ UNCHANGED <<saved,pick>>
Replace == /\ phase \in {"ready", "headers"} /\ pick' = "unset" /\ sent' = "unset"
           /\ phase' = "ready" /\ UNCHANGED saved
Resolve == /\ phase = "headers"
           /\ phase' = IF sent \in {"unset",saved} THEN "accepted" ELSE "held"
           /\ UNCHANGED <<saved,pick,sent>>
Next == Choose \/ Submit \/ Replace \/ Resolve
Spec == Init /\ [][Next]_vars
NoSubstitution == phase = "accepted" => sent \in {"unset",saved}
ExplicitOnly == phase # "ready" => sent = pick
=============================================================================
