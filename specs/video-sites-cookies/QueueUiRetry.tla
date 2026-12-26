-------------------------- MODULE QueueUiRetry --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES queue, pendingStop, stopDisabled, accountFailure, grant, bulkVisible
vars == <<queue, pendingStop, stopDisabled, accountFailure, grant, bulkVisible>>

Init == /\ queue = "running" /\ pendingStop = FALSE /\ stopDisabled = FALSE
        /\ accountFailure \in BOOLEAN /\ grant \in BOOLEAN /\ bulkVisible = FALSE

EndFull == /\ queue = "running" /\ queue' = "full"
           /\ UNCHANGED <<pendingStop, stopDisabled, accountFailure, grant, bulkVisible>>
BeginStop == /\ queue = "running" /\ ~pendingStop
             /\ pendingStop' = TRUE /\ stopDisabled' = TRUE
             /\ UNCHANGED <<queue, accountFailure, grant, bulkVisible>>
StopReply == /\ pendingStop
             /\ queue' = IF queue = "running" THEN "stopped" ELSE queue
             /\ pendingStop' = FALSE
             /\ stopDisabled' = IF Broken THEN stopDisabled ELSE FALSE
             /\ UNCHANGED <<accountFailure, grant, bulkVisible>>
StopReject == /\ pendingStop
              /\ pendingStop' = FALSE
              /\ stopDisabled' = IF Broken THEN stopDisabled ELSE FALSE
              /\ UNCHANGED <<queue, accountFailure, grant, bulkVisible>>
Retry == /\ queue = "full" /\ ~pendingStop
         /\ queue' = "running" /\ stopDisabled' = IF Broken THEN stopDisabled ELSE FALSE
         /\ UNCHANGED <<pendingStop, accountFailure, grant, bulkVisible>>
Finish == /\ queue = "running" /\ queue' = "done"
          /\ bulkVisible' = IF Broken THEN TRUE ELSE ~accountFailure
          /\ UNCHANGED <<pendingStop, stopDisabled, accountFailure, grant>>
Revoke == /\ grant /\ grant' = FALSE
          /\ UNCHANGED <<queue, pendingStop, stopDisabled, accountFailure, bulkVisible>>
Next == EndFull \/ BeginStop \/ StopReply \/ StopReject \/ Retry \/ Finish \/ Revoke
Spec == Init /\ [][Next]_vars
TypeOK == /\ queue \in {"running", "full", "stopped", "done"}
          /\ pendingStop \in BOOLEAN /\ stopDisabled \in BOOLEAN
          /\ accountFailure \in BOOLEAN /\ grant \in BOOLEAN /\ bulkVisible \in BOOLEAN
StopAvailable == queue = "running" /\ ~pendingStop => ~stopDisabled
BulkCountKnown == queue = "done" /\ bulkVisible => ~accountFailure
=============================================================================
