-------------------------- MODULE TabBulkClose --------------------------
CONSTANT DESIGN
VARIABLES scope, phase, matches, before, open
vars == <<scope, phase, matches, before, open>>

Grouped == {"A1","A2","B"}
Tabs == Grouped \cup {"loose"}
Target == IF scope = "groups" THEN open \cap Grouped ELSE open
Remaining == IF scope = "groups" THEN before \ Grouped ELSE {}

Init == /\ scope \in {"groups","tabs"}
        /\ phase = "menu"
        /\ matches \in SUBSET Tabs
        /\ open \in SUBSET Tabs \ {{}}
        /\ before = open

Review == /\ phase = "menu" /\ Target # {}
          /\ phase' = "confirm"
          /\ UNCHANGED <<scope, matches, open, before>>
Cancel == /\ phase \in {"menu","confirm"}
          /\ phase' = "cancelled"
          /\ UNCHANGED <<scope, matches, open, before>>
Confirm == /\ phase = "confirm" /\ Target # {}
           /\ open' = open \ (IF DESIGN = "filtered" THEN Target \cap matches ELSE Target)
           /\ phase' = "closed"
           /\ UNCHANGED <<scope, matches, before>>
\* The last card's X skips confirmation. The internal start page is not an open card.
CloseLast == /\ phase = "menu" /\ scope = "tabs" /\ open = {"loose"}
             /\ phase' = "closed"
             /\ open' = IF DESIGN = "phantom" THEN {"startPage"} ELSE {}
             /\ UNCHANGED <<scope, matches, before>>
Undo == /\ phase = "closed"
        /\ phase' = "restored"
        /\ open' = before
        /\ UNCHANGED <<scope, matches, before>>
\* A membership change requires a fresh review, even if the previous ids later return.
Changed == /\ phase = "confirm"
           /\ phase' = "cancelled"
           /\ open' \in SUBSET Tabs \ {open}
           /\ before' = open'
           /\ UNCHANGED <<scope, matches>>
Next == CloseLast \/ Review \/ Changed \/ Cancel \/ Confirm \/ Undo \/ (phase \in {"restored","cancelled"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
ExactScope == phase = "closed" => open = Remaining
NoLoss == phase # "closed" => open = before
=============================================================================
