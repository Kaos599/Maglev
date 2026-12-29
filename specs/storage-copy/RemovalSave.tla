----------------------- MODULE RemovalSave -----------------------
CONSTANT IgnoreWriteFailure
VARIABLES disk, live, answer
vars == <<disk, live, answer>>
Init == /\ disk = TRUE /\ live = TRUE /\ answer = "pending"
Remove ==
    /\ live /\ answer # "restart"
    /\ \E saved \in BOOLEAN :
       /\ disk' = ~saved
       /\ live' = ~(saved \/ IgnoreWriteFailure)
       /\ answer' = IF live' THEN "refused" ELSE "removed"
Restart ==
    /\ answer # "restart" /\ live' = disk /\ UNCHANGED disk /\ answer' = "restart"
Next == Remove \/ Restart
Spec == Init /\ [][Next]_vars
DurableRemoval == /\ live = disk
                  /\ (answer = "removed" => ~disk)
                  /\ (answer = "refused" => live)
=================================================================
