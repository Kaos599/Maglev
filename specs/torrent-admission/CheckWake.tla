---- MODULE CheckWake ----
\* The initial check started paused. A resume during it can need a second pass.
VARIABLES check, requested, allowed, waiter, wake, live
vars == <<check, requested, allowed, waiter, wake, live>>
Init == check = TRUE /\ requested = FALSE /\ allowed = TRUE
        /\ waiter = FALSE /\ wake = FALSE /\ live = FALSE
Resume == /\ check /\ allowed /\ ~requested
          /\ requested' = TRUE /\ waiter' = TRUE
          /\ UNCHANGED <<check, allowed, wake, live>>
Hold == /\ allowed /\ ~live /\ allowed' = FALSE
        /\ UNCHANGED <<check, requested, waiter, wake, live>>
Checked == /\ check /\ check' = FALSE
           /\ UNCHANGED <<requested, allowed, waiter, wake, live>>
Timeout == /\ waiter /\ waiter' = FALSE
           /\ UNCHANGED <<check, requested, allowed, wake, live>>
Notify == /\ waiter /\ ~check /\ ~live /\ waiter' = FALSE /\ wake' = TRUE
          /\ UNCHANGED <<check, requested, allowed, live>>
Plan == /\ requested /\ ~check /\ ~live /\ allowed
        /\ live' = TRUE /\ UNCHANGED <<check, requested, allowed, waiter>>
Periodic == /\ Plan /\ UNCHANGED wake
OnWake == /\ wake /\ wake' = FALSE
          /\ IF allowed /\ ~live THEN Plan ELSE UNCHANGED <<check, requested, allowed, waiter, live>>
Next == Resume \/ Hold \/ Checked \/ Timeout \/ Notify \/ Periodic \/ OnWake \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Checked) /\ WF_vars(Periodic) /\ WF_vars(OnWake)
Safe == live => (~check /\ requested /\ allowed)
Settles == requested ~> (live \/ ~allowed)
====
