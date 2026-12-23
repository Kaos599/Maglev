---- MODULE PendingHandoff ----
VARIABLES disk, phase, invalidated, delivered
vars == <<disk, phase, invalidated, delivered>>
Init == /\ disk = "old" /\ phase = "before" /\ invalidated = FALSE /\ delivered = "none"
Invalidate == /\ phase = "before" /\ disk' = "empty" /\ invalidated' = TRUE /\ phase' = "cleared"
              /\ UNCHANGED delivered
InvalidateFails == /\ phase = "before" /\ phase' = "failed"
                   /\ UNCHANGED <<disk, invalidated, delivered>>
Replace == /\ phase = "cleared" /\ disk' = "new" /\ phase' = "finished"
           /\ UNCHANGED <<invalidated, delivered>>
ReplaceFails == /\ phase = "cleared" /\ phase' = "failed"
                /\ UNCHANGED <<disk, invalidated, delivered>>
Restart == /\ phase \in {"before", "cleared", "failed", "finished"} /\ phase' = "taking"
           /\ UNCHANGED <<disk, invalidated, delivered>>
TakeFails == /\ phase = "taking" /\ disk # "empty" /\ phase' = "retry"
             /\ UNCHANGED <<disk, invalidated, delivered>>
RetryTake == /\ phase = "retry" /\ phase' = "taking"
             /\ UNCHANGED <<disk, invalidated, delivered>>
TakeSucceeds == /\ phase = "taking" /\ disk # "empty" /\ delivered' = disk
                /\ disk' = "empty" /\ phase' = "done" /\ UNCHANGED invalidated
Next == Invalidate \/ InvalidateFails \/ Replace \/ ReplaceFails \/ Restart \/ TakeFails \/ RetryTake \/ TakeSucceeds
Spec == Init /\ [][Next]_vars
OldGoneAfterInvalidation == invalidated => disk # "old" /\ delivered # "old"
DeliveredOnlyAfterClear == delivered # "none" => disk = "empty"
====
