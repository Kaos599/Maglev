------------------------- MODULE QueueCleanupTimer -------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES epoch, queue, timer, timerEpoch, attempts, closed, wrongClose, stopped, lostRetry
vars == <<epoch, queue, timer, timerEpoch, attempts, closed, wrongClose, stopped, lostRetry>>
Init == /\ epoch = 0 /\ queue = "ended" /\ timer = FALSE /\ timerEpoch = 0
        /\ attempts = 0 /\ closed = FALSE /\ wrongClose = FALSE /\ stopped = FALSE /\ lostRetry = FALSE
Schedule == /\ queue = "ended" /\ ~timer /\ attempts = 0
            /\ timer' = TRUE /\ timerEpoch' = epoch
            /\ UNCHANGED <<epoch, queue, attempts, closed, wrongClose, stopped, lostRetry>>
Restart == /\ queue = "ended" /\ epoch < 2
           /\ epoch' = epoch + 1 /\ queue' = "running" /\ timer' = IF Broken = "stale" THEN timer ELSE FALSE
           /\ stopped' = FALSE /\ attempts' = 0 /\ closed' = FALSE
           /\ UNCHANGED <<timerEpoch, wrongClose, lostRetry>>
End == /\ queue = "running" /\ queue' = "ended"
       /\ UNCHANGED <<epoch, timer, timerEpoch, attempts, closed, wrongClose, stopped, lostRetry>>
Fire == /\ timer
        /\ timer' = (Broken = "unbounded")
        /\ attempts' = IF attempts < 2 THEN attempts + 1 ELSE attempts
        /\ wrongClose' = (wrongClose \/ (timerEpoch # epoch /\ Broken = "stale"))
        /\ UNCHANGED <<epoch, queue, timerEpoch, closed, stopped, lostRetry>>
Explicit == /\ queue = "ended" /\ stopped' = TRUE /\ timer' = FALSE
            /\ UNCHANGED <<epoch, queue, timerEpoch, attempts, closed, wrongClose, lostRetry>>
RefusedRestart == /\ queue = "ended" /\ timer
                  /\ timer' = (Broken # "refused")
                  /\ lostRetry' = (lostRetry \/ ~timer')
                  /\ UNCHANGED <<epoch, queue, timerEpoch, attempts, closed, wrongClose, stopped>>
Next == Schedule \/ RefusedRestart \/ Restart \/ End \/ Fire \/ Explicit
Spec == Init /\ [][Next]_vars
NoStaleClose == ~wrongClose
Bounded == attempts <= 1
RefusedKeepsTicket == ~lostRetry
=============================================================================
