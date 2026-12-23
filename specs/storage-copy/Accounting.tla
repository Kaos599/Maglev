---- MODULE Accounting ----
EXTENDS Naturals
CONSTANT Design
VARIABLES target, staged, debt, bound, hold, picked, view, progress
vars == <<target, staged, debt, bound, hold, picked, view, progress>>
Init == /\ target \in {"A","B"} /\ staged \in BOOLEAN
        /\ debt = IF (target = "A" \/ Design = "all") /\ (staged \/ Design # "direct") THEN 8 ELSE 0
        /\ bound \in {"A","default"} /\ hold \in BOOLEAN /\ picked = "none" /\ view = "failed" /\ progress = FALSE
Pick(card) == /\ hold /\ picked' = card
              /\ hold' = ((card # bound /\ Design # "unrelated" /\ ~(card = "default" /\ Design = "wildcard")) \/ Design = "stuck")
              /\ UNCHANGED <<target,staged,debt,bound,view,progress>>
Retry == /\ ~hold /\ ~progress /\ progress' = TRUE
         /\ view' = IF Design = "stale" THEN "failed" ELSE "pending"
         /\ UNCHANGED <<target,staged,debt,bound,hold,picked>>
Next == (\E card \in {"A","B","default"} : Pick(card)) \/ Retry \/ (progress /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Pick(bound)) /\ WF_vars(Retry)
Fits == (4 + debt <= 10) = (target = "B")
Finishing == progress => view = "pending"
Scoped == picked \notin {"none",bound} => hold
Resumes == <>progress
====
