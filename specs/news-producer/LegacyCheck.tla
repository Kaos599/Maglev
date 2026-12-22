---- MODULE LegacyCheck ----
CONSTANT Design
VARIABLES owner, check, phase, credit, step
vars == <<owner, check, phase, credit, step>>
Init ==
    /\ owner \in {"legacy", "active", "waiting"}
    /\ check \in {"complete", "partial", "empty"}
    /\ phase = IF owner = "legacy" THEN "checking" ELSE owner
    /\ credit = FALSE /\ step = 0
Checked ==
    /\ step = 0 /\ step' = 1
    /\ phase' = IF phase = "checking" THEN
           IF check = "complete" /\ Design # "timestamp" THEN "seen" ELSE "active"
       ELSE IF Design = "all" /\ check = "complete" THEN "seen" ELSE phase
    /\ UNCHANGED <<owner, check, credit>>
Piece ==
    /\ step = 1 /\ step' = 2
    /\ credit' = (phase = "active" /\ check = "partial")
    /\ phase' = IF credit' THEN "seen" ELSE phase
    /\ UNCHANGED <<owner, check>>
Next == Checked \/ Piece \/ (step = 2 /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Baseline == step = 1 => (~credit /\ (phase = "seen" <=> owner = "legacy" /\ check = "complete"))
Protected == owner = "waiting" => phase = "waiting" /\ ~credit
Earned == step = 2 => (credit <=> owner # "waiting" /\ check = "partial")
Resolves == <>(step = 2)
====
