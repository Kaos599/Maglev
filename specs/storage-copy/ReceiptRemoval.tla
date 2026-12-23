---- MODULE ReceiptRemoval ----
CONSTANT Design
VARIABLES row, worker, receipt, document, removing, captured, deleteFiles
vars == <<row, worker, receipt, document, removing, captured, deleteFiles>>

Init == /\ row = TRUE /\ worker = "ready" /\ receipt = FALSE /\ document = TRUE
        /\ removing = "idle" /\ captured = FALSE /\ deleteFiles \in BOOLEAN

\* An old worker could pass its cancellation check before taking the receipt lock.
CheckEarly == /\ Design = "split" /\ row /\ worker = "ready"
              /\ worker' = "checked"
              /\ UNCHANGED <<row, receipt, document, removing, captured, deleteFiles>>

\* The old removal read the exact URI before the worker's receipt commit.
CaptureEarly == /\ Design = "split" /\ removing = "idle"
                /\ removing' = "captured" /\ captured' = receipt
                /\ UNCHANGED <<row, worker, receipt, document, deleteFiles>>

Remove ==
    /\ removing = (IF Design = "split" THEN "captured" ELSE "idle")
    /\ row' = FALSE /\ receipt' = FALSE /\ removing' = "removed"
    /\ captured' = IF Design = "split" THEN captured ELSE receipt
    /\ UNCHANGED <<worker, document, deleteFiles>>

Commit ==
    /\ IF Design = "split" THEN worker = "checked"
       ELSE row /\ worker = "ready"
    /\ receipt' = TRUE /\ worker' = "done"
    /\ UNCHANGED <<row, document, removing, captured, deleteFiles>>

Cancel ==
    /\ ~row /\ worker = "ready"
    /\ worker' = "done" /\ document' = (document /\ ~deleteFiles)
    /\ UNCHANGED <<row, receipt, removing, captured, deleteFiles>>

DeleteCaptured ==
    /\ removing = "removed" /\ removing' = "done"
    /\ document' = (document /\ ~(deleteFiles /\ captured))
    /\ UNCHANGED <<row, worker, receipt, captured, deleteFiles>>

Settled == removing = "done" /\ worker = "done"
Next == CheckEarly \/ CaptureEarly \/ Remove \/ Commit \/ Cancel \/ DeleteCaptured
        \/ (Settled /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
NoLateReceipt == ~row => ~receipt
CorrectFile == Settled => document = ~deleteFiles
====
