------------------------- MODULE DeleteRecovery -------------------------
CONSTANT Broken
VARIABLES phase, disk, cache, marker, pending, confirmed, resurrected
vars == <<phase, disk, cache, marker, pending, confirmed, resurrected>>
Init == /\ phase = "ready" /\ disk = TRUE /\ cache = TRUE /\ marker = FALSE
        /\ pending = FALSE /\ confirmed = FALSE /\ resurrected = FALSE
ClearStart == /\ phase = "ready" /\ disk /\ phase' = "clearing"
              /\ UNCHANGED <<disk, cache, marker, pending, confirmed, resurrected>>
ClearUnlink == /\ phase = "clearing" /\ disk /\ disk' = FALSE
               /\ cache' = (Broken = "cache") /\ UNCHANGED <<phase, marker, pending, confirmed, resurrected>>
FinishClear == /\ phase = "clearing" /\ ~disk /\ phase' = "ready" /\ marker' = TRUE
               /\ UNCHANGED <<disk, cache, pending, confirmed, resurrected>>
SaveAfterClear == /\ ~disk /\ (phase = "clearing" \/ (phase = "ready" /\ marker)) /\ disk' = TRUE
                  /\ resurrected' = cache /\ cache' = FALSE
                  /\ UNCHANGED <<phase, marker, pending, confirmed>>
DeleteEntry == /\ phase = "ready" /\ disk /\ phase' = "deleting" /\ disk' = FALSE
               /\ pending' = TRUE /\ UNCHANGED <<cache, marker, confirmed, resurrected>>
RetryDelete == /\ phase = "deleting" /\ pending /\ phase' = "done" /\ pending' = FALSE
               /\ confirmed' = (Broken # "retry") /\ UNCHANGED <<disk, cache, marker, resurrected>>
Next == ClearStart \/ ClearUnlink \/ FinishClear \/ SaveAfterClear \/ DeleteEntry \/ RetryDelete \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoResurrection == ~resurrected
SuccessConfirms == phase = "done" => confirmed
=============================================================================
