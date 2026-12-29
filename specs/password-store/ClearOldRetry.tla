----------------------------- MODULE ClearOldRetry -----------------------------
CONSTANTS RetryClearsVault, EarlySuccess, AutoDeletesUnknown
VARIABLES phase, old, fresh, protected, reply, authorized
vars == <<phase, old, fresh, protected, reply, authorized>>

Init == /\ phase = "idle" /\ old = TRUE /\ fresh = FALSE /\ protected = FALSE
        /\ reply = "none" /\ authorized = FALSE
Authorize == /\ phase = "idle" /\ phase' = "started" /\ authorized' = TRUE
             /\ UNCHANGED <<old, fresh, protected, reply>>
NativeClear == /\ phase = "started" /\ phase' = "pending"
               /\ UNCHANGED <<old, fresh, protected, reply, authorized>>
SaveNew == /\ phase \in {"pending", "done"} /\ ~protected
           /\ fresh' = TRUE /\ protected' = TRUE
           /\ UNCHANGED <<phase, old, reply, authorized>>
CleanupFails == /\ phase = "pending" /\ reply' = "failure"
                /\ UNCHANGED <<phase, old, fresh, protected, authorized>>
Retry == /\ phase = "pending" /\ reply' = "none"
         /\ fresh' = IF RetryClearsVault THEN FALSE ELSE fresh
         /\ UNCHANGED <<phase, old, protected, authorized>>
EraseOld == /\ phase = "pending" /\ old /\ old' = FALSE
            /\ UNCHANGED <<phase, fresh, protected, reply, authorized>>
Ack == /\ phase = "pending" /\ ~old /\ phase' = "done"
       /\ UNCHANGED <<old, fresh, protected, reply, authorized>>
Report == /\ reply # "success" /\ (phase = "done" \/ (EarlySuccess /\ phase = "pending"))
          /\ reply' = "success" /\ UNCHANGED <<phase, old, fresh, protected, authorized>>
Auto == /\ phase = "idle" /\ AutoDeletesUnknown /\ old' = FALSE
        /\ UNCHANGED <<phase, fresh, protected, reply, authorized>>
Restart == /\ reply' = "none" /\ UNCHANGED <<phase, old, fresh, protected, authorized>>
Next == Authorize \/ NativeClear \/ SaveNew \/ CleanupFails \/ Retry \/ EraseOld \/ Ack \/ Report \/ Auto \/ Restart
Spec == Init /\ [][Next]_vars
NewStays == protected => fresh
SuccessAfterErase == reply = "success" => ~old
NoUnapprovedDeletion == ~old => authorized
=============================================================================
