----------------------------- MODULE CardChoice -----------------------------
CONSTANT Design
VARIABLES defaultFat, folder, choice, phase, verdict
vars == <<defaultFat, folder, choice, phase, verdict>>
Init == /\ defaultFat \in BOOLEAN /\ folder \in {"default","phone","fat"}
        /\ choice = "none" /\ phase = "ask" /\ verdict = "waiting"
Select == /\ phase = "ask"
          /\ choice' \in {"small","large","estimate","extract","join"}
          /\ phase' = "card" /\ UNCHANGED <<defaultFat, folder, verdict>>
Fat == IF folder = "default" THEN defaultFat ELSE folder = "fat"
Limit == Fat /\ choice = "large"
Check == /\ phase \in {"card","queued","retry"}
         /\ LET fat == IF Design = "defaultOnly" THEN defaultFat ELSE Fat
                known == choice = "large" \/ (Design = "estimate" /\ choice \in {"estimate","extract","join"})
                skip == (Design = "ask" /\ phase = "card") \/ (Design = "queue" /\ phase = "queued")
            IN verdict' = IF fat /\ known /\ ~skip THEN "refuse" ELSE "allow"
         /\ phase' = "checked" /\ UNCHANGED <<choice, folder, defaultFat>>
\* A job can be queued before the read finishes. Retry keeps the explicit folder.
Again == /\ phase = "checked" /\ phase' \in {"queued","retry"}
         /\ defaultFat' \in BOOLEAN /\ verdict' = "waiting"
         /\ UNCHANGED <<choice, folder>>
Next == Select \/ Check \/ Again
Spec == Init /\ [][Next]_vars /\ WF_vars(Select) /\ WF_vars(Check)
Correct == phase = "checked" => ((verdict = "refuse") = Limit)
Progress == (phase # "checked") ~> (phase = "checked")
=============================================================================
