----------------------- MODULE RemovalReceipt -----------------------
\* One authorized transfer. A missing target proves absence only after dispatch.
CONSTANT Design
VARIABLES answer, stage, cancelled, receipt
vars == <<answer, stage, cancelled, receipt>>
Init == /\ answer \in {"listGone", "deleted", "gone", "unknown"}
        /\ stage = "list" /\ cancelled = FALSE /\ receipt = "original"
List == /\ stage = "list"
        /\ stage' = IF answer = "listGone" THEN "done" ELSE "sent"
        /\ receipt' = IF answer = "listGone" /\ Design = "list" THEN "none" ELSE receipt
        /\ UNCHANGED <<answer, cancelled>>
Disconnect == /\ stage = "sent" /\ ~cancelled /\ cancelled' = TRUE
              /\ UNCHANGED <<answer, stage, receipt>>
Replace == /\ stage = "sent" /\ receipt = "original"
           /\ receipt' \in {"otherOwner", "otherId"}
           /\ UNCHANGED <<answer, stage, cancelled>>
Confirmed == answer \in {"deleted", "gone"}
Reply == /\ stage = "sent" /\ stage' = "done"
         /\ receipt' = IF Confirmed /\ (receipt = "original" \/ Design = "blind")
                                   /\ (~cancelled \/ Design # "phase")
                       THEN (IF receipt = "original" THEN "none" ELSE "lostReplacement") ELSE receipt
         /\ UNCHANGED <<answer, cancelled>>
Next == List \/ Disconnect \/ Replace \/ Reply \/ (stage = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(List) /\ WF_vars(Reply)
Evidence == receipt = "none" => Confirmed
Retired == stage = "done" /\ Confirmed => receipt # "original"
Preserved == receipt # "lostReplacement"
Settled == <>(stage = "done")
====================================================================
