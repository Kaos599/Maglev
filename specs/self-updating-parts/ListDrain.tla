---- MODULE ListDrain ----
CONSTANT Design
VARIABLES step, draining, retried, charged, waited
vars == <<step, draining, retried, charged, waited>>
Init == /\ step = "retry" /\ draining = TRUE /\ retried = FALSE
        /\ charged = FALSE /\ waited = FALSE
Manual == /\ step = "retry" /\ step' = IF Design = "drop" THEN "filter" ELSE "waiting"
          /\ retried' = (Design = "overlap")
          /\ UNCHANGED <<draining, charged, waited>>
Settle == /\ step = "waiting" /\ draining' = FALSE /\ step' = "filter"
          /\ retried' = TRUE /\ UNCHANGED <<charged, waited>>
Timeout == /\ step = "waiting" /\ step' = "expired"
           /\ UNCHANGED <<draining, retried, charged, waited>>
Filter == /\ step = "filter" /\ step' = "end" /\ waited' \in BOOLEAN
          /\ charged' = (~waited' \/ Design = "charge")
          /\ UNCHANGED <<draining, retried>>
Next == Manual \/ Settle \/ Timeout \/ Filter \/ (step \in {"expired","end"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Single == ~(retried /\ draining)
Kept == step = "filter" => retried
Due == waited => ~charged
Released == <>(step \in {"expired","end"})
====
