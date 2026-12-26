---- MODULE Publication ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, winner, account, plan, job, dismissed, rendered
vars == <<phase, winner, account, plan, job, dismissed, rendered>>
\* One outstanding approval A. B already has a running transfer.
Init == /\ phase = "waiting" /\ winner = "B" /\ account = "B"
        /\ plan = "B" /\ job = "running" /\ dismissed = FALSE /\ rendered = FALSE
Render == /\ ~rendered /\ phase = "waiting" /\ rendered' = TRUE
          /\ UNCHANGED <<phase,winner,account,plan,job,dismissed>>
Dismiss == /\ ~dismissed /\ phase \in {"waiting","returned"}
           /\ dismissed' = TRUE
           /\ phase' = IF ~rendered /\ Design = "lateClose" THEN phase ELSE "cancelled"
           /\ UNCHANGED <<winner,account,plan,job,rendered>>
Reply == /\ phase \in {"waiting","cancelled"}
         /\ phase' = IF phase = "cancelled" THEN "done" ELSE "returned"
         /\ account' = IF Design = "earlyAccount" THEN "A" ELSE account
         /\ job' = IF Design = "earlyAccount" THEN "otherAccount" ELSE job
         /\ plan' = IF Design = "earlyPlan" THEN "A" ELSE plan
         /\ UNCHANGED <<winner,dismissed,rendered>>
Save(ok) == /\ phase = "returned" /\ phase' = "done"
            /\ winner' = IF ok THEN "A" ELSE winner
            /\ LET publish == ok \/ Design = "failedSave"
               IN /\ account' = IF publish THEN "A" ELSE account
                  /\ plan' = IF publish THEN "A" ELSE plan
                  /\ job' = IF publish THEN "otherAccount" ELSE job
            /\ UNCHANGED <<dismissed,rendered>>
Next == Render \/ Dismiss \/ Reply \/ Save(TRUE) \/ Save(FALSE)
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Owned == /\ account = winner /\ plan = winner
         /\ (job = "running") = (winner = "B")
         /\ (dismissed => winner = "B")
Settled == <>(phase \in {"done","cancelled"})
====
