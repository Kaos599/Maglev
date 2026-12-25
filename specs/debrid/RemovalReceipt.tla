----------------------- MODULE RemovalReceipt -----------------------
\* One authorized transfer. A missing target proves absence only after dispatch.
\* Send again can start a new job while the delete is on the wire. The receipt
\* then sits in the job's history, and the answer still belongs to it.
CONSTANT Design
VARIABLES answer, stage, cancelled, receipt, kept, newJobFailed
vars == <<answer, stage, cancelled, receipt, kept, newJobFailed>>
Init == /\ answer \in {"listGone", "deleted", "gone", "unknown"}
        /\ stage = "list" /\ cancelled = FALSE /\ receipt = "original"
        /\ kept = FALSE /\ newJobFailed = FALSE
List == /\ stage = "list"
        /\ stage' = IF answer = "listGone" THEN "done" ELSE "sent"
        /\ receipt' = IF answer = "listGone" /\ Design = "list" THEN "none" ELSE receipt
        /\ UNCHANGED <<answer, cancelled, kept, newJobFailed>>
Disconnect == /\ stage = "sent" /\ ~cancelled /\ cancelled' = TRUE
              /\ UNCHANGED <<answer, stage, receipt, kept, newJobFailed>>
Replace == /\ stage = "sent" /\ receipt = "original"
           /\ receipt' \in {"otherOwner", "otherId"}
           /\ UNCHANGED <<answer, stage, cancelled, kept, newJobFailed>>
SendAgain == /\ stage = "sent" /\ receipt = "original" /\ ~cancelled
             /\ receipt' = "newJob" /\ kept' = TRUE
             /\ UNCHANGED <<answer, stage, cancelled, newJobFailed>>
Confirmed == answer \in {"deleted", "gone"}
Reply == /\ stage = "sent" /\ stage' = "done"
         /\ receipt' = IF Confirmed /\ (receipt = "original" \/ Design = "blind")
                                   /\ (~cancelled \/ Design # "phase")
                       THEN (IF receipt = "original" THEN "none" ELSE "lostReplacement") ELSE receipt
         /\ kept' = (kept /\ (~Confirmed \/ Design = "activeOnly"))
         /\ newJobFailed' = (Design = "failNewJob" /\ Confirmed /\ receipt = "newJob")
         /\ UNCHANGED <<answer, cancelled>>
Next == List \/ Disconnect \/ Replace \/ SendAgain \/ Reply \/ (stage = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(List) /\ WF_vars(Reply)
Evidence == receipt = "none" => Confirmed
Retired == stage = "done" /\ Confirmed => receipt # "original"
KeptRetired == stage = "done" /\ Confirmed => ~kept
KeptUntilConfirmed == receipt = "newJob" /\ ~Confirmed => kept
Preserved == receipt # "lostReplacement"
NewJobUntouched == ~newJobFailed
Settled == <>(stage = "done")
====================================================================
