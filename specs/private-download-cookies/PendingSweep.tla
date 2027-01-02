----------------------------- MODULE PendingSweep -----------------------------
EXTENDS Naturals
VARIABLES stage, loaded, sweeps
vars == <<stage, loaded, sweeps>>
Init == /\ stage = "before"
        /\ loaded = FALSE
        /\ sweeps = 0
IdleClean == /\ stage = "before" /\ ~loaded
             /\ stage' = "clean" /\ UNCHANGED <<loaded, sweeps>>
IdleReady == /\ stage = "before" /\ stage' = "done"
             /\ loaded' = TRUE /\ sweeps' = sweeps + 1
IdleMissing == /\ stage = "before" /\ ~loaded /\ stage' = "failed"
               /\ UNCHANGED <<loaded, sweeps>>
Register == /\ stage = "failed"
            /\ stage' = IF loaded THEN "queued" ELSE "pending"
            /\ UNCHANGED <<loaded, sweeps>>
Load == /\ loaded' = TRUE
        /\ stage' = IF stage = "pending" THEN "queued" ELSE stage
        /\ UNCHANGED sweeps
Fail == /\ loaded /\ loaded' = FALSE /\ UNCHANGED <<stage, sweeps>>
\* A worker's posted callback sees a failed provider and leaves cleanup pending.
RetryLater == /\ stage = "queued" /\ ~loaded /\ stage' = "pending"
              /\ UNCHANGED <<loaded, sweeps>>
MainSweep == /\ stage = "queued" /\ loaded /\ stage' = "done"
             /\ sweeps' = sweeps + 1 /\ UNCHANGED loaded
Next == IdleClean \/ IdleReady \/ IdleMissing \/ Register \/ Load \/ MainSweep \/ Fail \/ RetryLater
Spec == Init /\ [][Next]_vars /\ WF_vars(Register) /\ WF_vars(MainSweep)
Safe == /\ sweeps \in 0..1
        /\ (sweeps = 1) = (stage = "done")
        /\ (stage = "pending" => ~loaded)
Recovery == (<>[]loaded) => ((stage \in {"failed", "pending", "queued"}) ~> (sweeps = 1))
=============================================================================
