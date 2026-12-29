---- MODULE CheckWake ----
\* A resume during the first paused check cannot replace its startup mode.
\* Completion wakes the existing planner, which must read current permissions.
VARIABLES check, requested, allowed, wake, live
vars == <<check, requested, allowed, wake, live>>
Init == check = TRUE /\ requested = FALSE /\ allowed = TRUE /\ wake = FALSE /\ live = FALSE
Resume == /\ check /\ allowed /\ ~requested
          /\ requested' = TRUE /\ UNCHANGED <<check, allowed, wake, live>>
Hold == /\ allowed /\ ~live /\ allowed' = FALSE
        /\ UNCHANGED <<check, requested, wake, live>>
Checked == /\ check /\ check' = FALSE /\ wake' = requested
           /\ UNCHANGED <<requested, allowed, live>>
Plan == /\ wake /\ wake' = FALSE /\ live' = allowed
        /\ UNCHANGED <<check, requested, allowed>>
Next == Resume \/ Hold \/ Checked \/ Plan \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Checked) /\ WF_vars(Plan)
Safe == live => (~check /\ allowed)
Settles == requested ~> (live \/ ~allowed)
====
