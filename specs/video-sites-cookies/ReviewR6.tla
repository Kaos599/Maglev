--------------------------- MODULE ReviewR6 ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES readable, grant, revoked, generation, oldGeneration, timers, staleApplied, waiting, account, resume, shown
vars == <<readable, grant, revoked, generation, oldGeneration, timers, staleApplied, waiting, account, resume, shown>>
Init == /\ readable = FALSE /\ grant = TRUE /\ revoked = FALSE
        /\ generation = 0 /\ oldGeneration = 0 /\ timers = 0 /\ staleApplied = FALSE
        /\ waiting \in BOOLEAN /\ account \in BOOLEAN /\ resume = FALSE /\ shown = FALSE
Recover == /\ ~readable /\ readable' = TRUE /\ UNCHANGED <<grant, revoked, generation, oldGeneration, timers, staleApplied, waiting, account, resume, shown>>
Revoke == /\ grant /\ (readable \/ Broken = "revoke") /\ grant' = FALSE /\ revoked' = TRUE
          /\ UNCHANGED <<readable, generation, oldGeneration, timers, staleApplied, waiting, account, resume, shown>>
BadRevoke == /\ ~readable /\ grant /\ Broken = "revoke" /\ revoked' = TRUE
             /\ UNCHANGED <<readable, grant, generation, oldGeneration, timers, staleApplied, waiting, account, resume, shown>>
Refresh == /\ generation = 0 /\ generation' = 1 /\ timers' = 0
           /\ UNCHANGED <<readable, grant, revoked, oldGeneration, staleApplied, waiting, account, resume, shown>>
Reply == /\ generation = 1 /\ oldGeneration = 0
         /\ staleApplied' = (Broken = "poll") /\ timers' = IF Broken = "poll" THEN 2 ELSE 1
         /\ UNCHANGED <<readable, grant, revoked, generation, oldGeneration, waiting, account, resume, shown>>
Show == /\ resume' = (waiting /\ (~account \/ Broken # "hidden")) /\ shown' = TRUE
        /\ UNCHANGED <<readable, grant, revoked, generation, oldGeneration, timers, staleApplied, waiting, account>>
Next == Recover \/ Revoke \/ BadRevoke \/ Refresh \/ Reply \/ Show \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Revocation == revoked => ~grant
OnePoll == timers <= 1 /\ ~staleApplied
WaitingReachable == shown /\ waiting => resume
=============================================================================
