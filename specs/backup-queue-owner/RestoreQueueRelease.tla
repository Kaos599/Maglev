---- MODULE RestoreQueueRelease ----
CONSTANT Recheck
VARIABLES phase, paused, stale, warning
vars == <<phase, paused, stale, warning>>
Init == /\ phase = "recovering"
        /\ paused = FALSE /\ stale = FALSE /\ warning = FALSE
Pause == /\ ~paused /\ paused' = TRUE
         /\ UNCHANGED <<phase, stale, warning>>
Release == /\ phase = "recovering"
           /\ phase' = IF Recheck /\ paused THEN "held" ELSE "released"
           /\ stale' = (paused /\ ~Recheck)
           /\ UNCHANGED <<paused, warning>>
NextChild == /\ phase = "released"
             /\ phase' = IF paused THEN "retry" ELSE "done"
             /\ warning' = (paused /\ ~Recheck)
             /\ UNCHANGED <<paused, stale>>
Spec == Init /\ [][Pause \/ Release \/ NextChild]_vars
PreservePause == ~stale /\ ~warning
====
