---------------------------- MODULE MemberAccess ----------------------------
CONSTANT Bug
VARIABLES row, actual, shown, bytes, canDelete
vars == <<row, actual, shown, bytes, canDelete>>
Init == /\ row = "opening" /\ actual = "none" /\ shown = "none"
        /\ bytes = TRUE /\ canDelete = FALSE
Result == /\ row \in {"opening", "retrying"}
          /\ actual' \in {"denied", "metadata", "missing", "loaded"}
          /\ row' = IF actual' \in {"denied", "metadata"} THEN "deferred" ELSE actual'
          /\ shown' = IF actual' = "denied" /\ Bug = "flatten" THEN "metadata" ELSE actual'
          /\ canDelete' = (actual' = "loaded" \/ (actual' = "denied" /\ Bug = "offer"))
          /\ UNCHANGED bytes
Retry == /\ row = "deferred" /\ row' = "retrying"
         /\ UNCHANGED <<actual, shown, bytes, canDelete>>
Keep == /\ row = "deferred" /\ row' = "removed"
        /\ UNCHANGED <<actual, shown, bytes, canDelete>>
Next == Result \/ Retry \/ Keep \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Result)
Safe == bytes /\ (actual = shown) /\ (canDelete => row = "loaded")
Settles == (row = "retrying") ~> (row # "retrying")
=============================================================================
