----------------------------- MODULE PostReview -----------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES phase, proof, saved, page, views, selected
vars == <<phase, proof, saved, page, views, selected>>
\* A board of three: two views on screen at one end, the last item alone at the other.
Tiles == 1..3
Window(p) == IF p = 1 THEN {1,2} ELSE {3}
Init == /\ phase = "read" /\ proof \in {"variant","conflict","legacy","marked","receipt"}
        /\ saved = FALSE /\ page = 1 /\ views = Window(1) /\ selected = {2,3}
Decide == /\ phase = "read"
          /\ phase' = IF proof = "legacy" /\ Design # "position" THEN "choose" ELSE "settled"
          /\ saved' = CASE proof = "legacy" -> Design = "position"
                          [] proof = "conflict" -> Design = "first"
                          [] proof = "variant" -> Design # "drop"
                          [] OTHER -> TRUE
          /\ UNCHANGED <<proof,page,views,selected>>
Turn == /\ page' = 3 - page
        /\ views' = IF Design = "eager" THEN Tiles ELSE Window(page')
        /\ UNCHANGED <<phase,proof,saved,selected>>
Next == Decide \/ Turn
Spec == Init /\ [][Next]_vars /\ WF_vars(Decide)
Identity == phase # "read" => /\ saved = (proof \in {"variant","marked","receipt"})
                              /\ (phase = "choose") = (proof = "legacy")
Bounded == /\ Cardinality(views) <= 2 /\ views = Window(page) /\ selected = {2,3}
Responds == <>(phase # "read")
=============================================================================
