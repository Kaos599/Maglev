---------------------- MODULE CheckedFileFallback ----------------------
CONSTANT Design
VARIABLES phase, checked, target, queued, held, result, owns, request, resume
vars == <<phase, checked, target, queued, held, result, owns, request, resume>>
Init == /\ phase = "waiting" /\ checked = "none" /\ target \in {"free", "duplicate", "unknown"}
        /\ queued \in BOOLEAN /\ held \in BOOLEAN /\ result = "none" /\ owns = FALSE
        /\ request = FALSE /\ resume = FALSE
Check == /\ phase = "waiting" /\ phase' = "checked" /\ checked' = target
         /\ UNCHANGED <<target, queued, held, result, owns, request, resume>>
Change == /\ phase = "checked" /\ target = "free" /\ target' = "duplicate"
          /\ UNCHANGED <<phase, checked, queued, held, result, owns, request, resume>>
Add == /\ phase = "checked" /\ phase' = "done"
       /\ result' = IF target = "duplicate" THEN "duplicate"
                    ELSE IF checked = "free" \/ Design = "unchecked" THEN "added" ELSE "failed"
       /\ owns' = (result' = "added" \/ (result' = "duplicate" /\ Design = "ownership"))
       /\ request' = (result' = "added" /\ (~queued \/ Design = "probe"))
       /\ UNCHANGED <<checked, target, queued, held, resume>>
Resume == /\ phase = "done" /\ queued /\ result = "added" /\ ~resume
          /\ resume' = TRUE /\ request' = TRUE
          /\ UNCHANGED <<phase, checked, target, queued, held, result, owns>>
Next == Check \/ Change \/ Add \/ Resume \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
CheckedOnly == (result = "added") => checked = "free" /\ target = "free"
NoQueuedProbe == (queued /\ ~resume) => ~request
OwnsNewOnly == owns => result = "added"
=============================================================================
