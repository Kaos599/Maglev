------------------------------ MODULE PlayerType ------------------------------
CONSTANT DESIGN
VARIABLES declared, verified, shown
vars == <<declared, verified, shown>>
Types == {"hls", "dash"}
Init == /\ declared = "none" /\ verified = "none" /\ shown = "none"
Declare(t) ==
    /\ declared' = t
    /\ UNCHANGED verified
    /\ shown' = IF verified # "none" /\ DESIGN # "overwrite" THEN verified
                ELSE IF DESIGN = "first" /\ shown # "none" THEN shown ELSE t
Verify(t) ==
    /\ verified = "none"
    /\ verified' = t /\ shown' = t
    /\ UNCHANGED declared
Spec == Init /\ [][\E t \in Types : Declare(t) \/ Verify(t)]_vars
Current == shown = IF verified = "none" THEN declared ELSE verified
=============================================================================
