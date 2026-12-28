---------------------------- MODULE RestoreWrite ---------------------------
CONSTANT Broken
VARIABLES phase, disk, row, news, receipt
vars == <<phase, disk, row, news, receipt>>
Init == /\ phase = "add" /\ disk = FALSE /\ row = FALSE /\ news = FALSE /\ receipt = FALSE
Fail == /\ phase = "add" /\ phase' = "retry"
        /\ row' = (Broken = "row") /\ news' = (Broken = "news")
        /\ receipt' = (Broken = "receipt") /\ UNCHANGED disk
Save == /\ phase \in {"add", "retry"} /\ ~row /\ phase' = "saved"
        /\ disk' = TRUE /\ row' = TRUE /\ news' = TRUE /\ receipt' = TRUE
Restart == /\ phase = "saved" /\ phase' = "cold"
           /\ row' = disk /\ news' = (disk /\ Broken # "restart")
           /\ UNCHANGED <<receipt, disk>>
NoIdentity == /\ phase = "add" /\ phase' = "retry"
              /\ disk' = (Broken = "identity") /\ row' = disk' /\ news' = disk'
              /\ UNCHANGED receipt
Next == NoIdentity \/ Fail \/ Save \/ Restart \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
ReceiptOnDisk == receipt => disk
FailedAddIsClean == phase = "retry" => (~row /\ ~news)
RetrySurvives == phase = "cold" => (row /\ news /\ receipt)
=============================================================================
