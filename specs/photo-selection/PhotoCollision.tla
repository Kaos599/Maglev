------------------------- MODULE PhotoCollision -------------------------
CONSTANT Design
VARIABLES old, source, sameUrl, owner, paused, accepts, phase, tried
vars == <<old, source, sameUrl, owner, paused, accepts, phase, tried>>
fixed == <<old, source, sameUrl, owner, paused, accepts>>
Init == /\ old \in {"original","cdn"} /\ source \in {"original","cdn"}
        /\ sameUrl \in BOOLEAN /\ (sameUrl => old = source)
        /\ owner \in {"saved","error","other","unverified","gone","racing","new","unmarked"}
        /\ paused \in BOOLEAN /\ accepts \in BOOLEAN
        /\ phase = "claim" /\ tried = FALSE
Claim == /\ phase = "claim"
         /\ phase' = IF owner = "saved" /\ (old = source \/ Design # "url")
                     THEN "duplicate" ELSE "adding"
         /\ UNCHANGED <<fixed,tried>>
Add == /\ phase = "adding"
       /\ phase' = CASE owner \in {"saved","new"} \/ (owner = "unmarked" /\ ~sameUrl) -> "added"
                     [] owner = "unmarked" -> IF Design = "marksOnly" THEN "failed" ELSE "duplicate"
                     [] owner = "error" /\ ~sameUrl /\ Design # "alwaysRetry" -> "added"
                     [] Design = "blind" \/ owner = "racing" -> "duplicate"
                     [] owner = "error" \/ Design = "any" -> IF paused THEN "deferred" ELSE "retry"
                     [] OTHER -> "failed"
       /\ UNCHANGED <<fixed,tried>>
Retry == /\ phase = "retry" /\ tried' = TRUE
         /\ phase' = IF accepts THEN "retried" ELSE IF Design = "hide" THEN "duplicate" ELSE "failed"
         /\ UNCHANGED fixed
Stop == /\ phase \in {"claim","adding"} /\ phase' = "stopped" /\ UNCHANGED <<fixed,tried>>
Terminal == phase \notin {"claim","adding","retry"}
Next == Claim \/ Add \/ Retry \/ Stop \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Retained == owner = "saved" => phase \in {"claim","duplicate","stopped"}
Verified == phase \in {"retry","retried","deferred"} => owner = "error"
Honest == phase = "duplicate" => owner \in {"saved","racing"} \/ (owner = "unmarked" /\ sameUrl)
\* A live download on this post from before marks existed. A collision on its link is the same file.
Unmarked == (Terminal /\ owner = "unmarked" /\ phase # "stopped") => phase = (IF sameUrl THEN "duplicate" ELSE "added")
RetryResult == (Terminal /\ owner = "error" /\ phase # "stopped") =>
    (IF ~sameUrl THEN phase = "added" /\ ~tried
     ELSE IF paused THEN phase = "deferred" /\ ~tried
     ELSE tried /\ phase = (IF accepts THEN "retried" ELSE "failed"))
Settles == <>Terminal
=============================================================================
