------------------------------ MODULE ClearReviewAck -------------------------
CONSTANT Broken
VARIABLES marker, issued, reply, changed
vars == <<marker, issued, reply, changed>>
Init == /\ marker = TRUE /\ issued = FALSE /\ reply = "pending" /\ changed = FALSE
Begin == /\ marker /\ ~issued /\ issued' = TRUE
         /\ UNCHANGED <<marker, reply, changed>>
CommitLost == /\ issued /\ marker /\ ~changed /\ marker' = FALSE
              /\ UNCHANGED <<issued, reply, changed>>
NewSave == /\ ~changed /\ changed' = TRUE /\ UNCHANGED <<marker, issued, reply>>
Refuse == /\ issued /\ marker /\ changed /\ reply = "pending"
          /\ reply' = "review" /\ UNCHANGED <<marker, issued, changed>>
Observe == /\ ~marker /\ issued /\ reply = "pending"
           /\ Broken # "stuck"
           /\ reply' = IF changed THEN "review" ELSE "ok"
           /\ UNCHANGED <<marker, issued, changed>>
Spec == Init /\ [][Begin \/ CommitLost \/ NewSave \/ Refuse \/ Observe]_vars
ReviewRecoverable == (~marker /\ issued /\ reply = "pending") => ENABLED Observe
=============================================================================
