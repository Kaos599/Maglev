------------------------------ MODULE BoundLink ------------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES step, path, current, freeA, freeB, sibling, charged, writing
vars == <<step, path, current, freeA, freeB, sibling, charged, writing>>
Init == /\ step = "confirmed" /\ path \in {"resume","restart"}
        /\ current = "A" /\ freeA \in {1,6,8} /\ freeB \in {1,8}
        /\ sibling \in {"active","finished","published"}
        /\ charged = "none" /\ writing = FALSE
Switch == /\ step = "confirmed" /\ step' = "ready"
          /\ current' \in {"B","direct"}
          /\ UNCHANGED <<path, freeA, freeB, sibling, charged, writing>>
Admit == /\ step = "ready" /\ step' = "checked"
         /\ charged' = CASE Design = "default" -> current
                           [] Design = "skip" /\ path = "restart" /\ current = "direct" -> "none"
                           [] OTHER -> "A"
         /\ LET debt == IF sibling = "published" \/ Design = "debt" THEN 0 ELSE 2
            IN writing' = CASE charged' = "A" -> freeA >= 5 + debt + 1
                               [] charged' = "B" -> freeB >= 6
                               [] OTHER -> TRUE
         /\ UNCHANGED <<path, current, freeA, freeB, sibling>>
Next == Switch \/ Admit \/ (step = "checked" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Switch) /\ WF_vars(Admit)
Confirmed == step = "checked" => charged = "A"
OwnCapacity == step = "checked" => writing = (freeA >= 6 + (IF sibling = "published" THEN 0 ELSE 2))
Settles == <>(step = "checked")
=============================================================================
