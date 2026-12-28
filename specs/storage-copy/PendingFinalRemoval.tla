-------------------------- MODULE PendingFinalRemoval -------------------------
EXTENDS TLC
CONSTANT ConfirmPending
VARIABLES row, document, receipt, worker, result
vars == <<row, document, receipt, worker, result>>

Init == /\ row = TRUE /\ document = FALSE /\ receipt = "none" /\ worker = TRUE /\ result = "none"

BeginPublish ==
    /\ row /\ worker /\ receipt = "none"
    /\ document' = TRUE /\ receipt' = "pending"
    /\ UNCHANGED <<row, worker, result>>

CommitReceipt ==
    /\ row /\ worker /\ receipt = "pending"
    /\ receipt' = "owned"
    /\ UNCHANGED <<row, document, worker, result>>

Crash ==
    /\ worker /\ worker' = FALSE
    /\ UNCHANGED <<row, document, receipt, result>>

Delete ==
    /\ row /\ ~worker
    /\ row' = FALSE
    /\ IF receipt = "owned"
          THEN /\ document' = FALSE /\ receipt' = "none" /\ result' = "success"
          ELSE /\ UNCHANGED <<document, receipt>>
               /\ result' = IF receipt = "pending" /\ ~ConfirmPending THEN "partial" ELSE "success"
    /\ UNCHANGED worker

Next == BeginPublish \/ CommitReceipt \/ Crash \/ Delete
Spec == Init /\ [][Next]_vars
ConfirmedMeansGone == result = "success" => ~document
PendingEvidenceRetained == ~row /\ document => receipt = "pending"
=============================================================================
