---- MODULE StorageHoldReceipt ----
CONSTANT KeepHeld
VARIABLES row, pending, overridden
vars == <<row, pending, overridden>>
Init == /\ row = "paused"
        /\ pending = TRUE
        /\ overridden = FALSE
Hold == /\ row = "paused"
        /\ pending
        /\ row' = "storage-held"
        /\ pending' = KeepHeld
        /\ UNCHANGED overridden
SpaceReturns == /\ row = "storage-held"
                /\ row' = "running"
                /\ UNCHANGED <<pending, overridden>>
ManualPause == /\ row = "running"
               /\ row' = "manually-paused"
               /\ UNCHANGED <<pending, overridden>>
TryAgain == /\ pending
            /\ row = "manually-paused"
            /\ row' = "running"
            /\ pending' = FALSE
            /\ overridden' = TRUE
Next == Hold \/ SpaceReturns \/ ManualPause \/ TryAgain
Spec == Init /\ [][Next]_vars
ManualPauseSurvives == ~overridden
====
