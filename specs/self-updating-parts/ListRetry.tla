---- MODULE ListRetry ----
CONSTANT Design
VARIABLES phase, paid, pending, attempted, timedOut, applied, restarted
vars == <<phase, paid, pending, attempted, timedOut, applied, restarted>>
Init == /\ phase = "sources" /\ paid = FALSE /\ pending = FALSE /\ attempted = FALSE
        /\ timedOut = FALSE /\ applied = FALSE /\ restarted = FALSE
Done == /\ ~timedOut /\ phase = "sources" /\ phase' = "filters" /\ applied' = TRUE
        /\ UNCHANGED <<paid,pending,attempted,timedOut,restarted>>
Timeout == /\ phase = "sources" /\ phase' = IF Design = "stuck" THEN "sources" ELSE "filters"
           /\ timedOut' = TRUE
           /\ UNCHANGED <<paid,pending,attempted,applied,restarted>>
Leave == /\ phase = "filters" /\ ~restarted
         /\ phase' = "away" /\ pending' = TRUE /\ paid' = (Design = "early")
         /\ UNCHANGED <<attempted,timedOut,applied,restarted>>
Return == /\ phase = "away" /\ restarted' = TRUE
          /\ phase' = IF paid \/ Design = "miss" THEN "done" ELSE "filters"
          /\ UNCHANGED <<paid,pending,attempted,timedOut,applied>>
Run == /\ phase = "filters" /\ phase' = "done" /\ paid' = TRUE /\ attempted' = TRUE
       /\ pending' = FALSE /\ UNCHANGED <<timedOut,applied,restarted>>
Late == /\ timedOut /\ Design = "late" /\ applied' = TRUE
        /\ UNCHANGED <<phase,paid,pending,attempted,timedOut,restarted>>
Next == Done \/ Timeout \/ Leave \/ Return \/ Run \/ Late \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Both == paid => attempted
Resumed == phase = "done" => ~pending
NoLate == timedOut => ~applied
Released == <>(phase = "done")
====
