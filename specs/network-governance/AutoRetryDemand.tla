---- MODULE AutoRetryDemand ----
EXTENDS Naturals
CONSTANT Design, Reply
VARIABLES phase, passes, ack, network, checked, charged, safeCharge
vars == <<phase, passes, ack, network, checked, charged, safeCharge>>

(* The per-input timer burst is spent. Only a worker with an eligible row
   supplies work in this model. Reply is the outcome of its one pass. *)
Init ==
    /\ phase = "idle" /\ passes = 0 /\ ack = "unknown"
    /\ network = 0 /\ checked = 0 /\ charged = FALSE /\ safeCharge = TRUE

WorkerAttempt ==
    /\ phase = "idle" /\ phase' = "checking"
    /\ UNCHANGED <<passes, ack, network, checked, charged, safeCharge>>

Reconcile ==
    /\ phase = "checking" /\ phase' = "admission"
    /\ passes' = IF Design = "skip" THEN passes ELSE passes + 1
    /\ ack' = IF Design = "skip" THEN ack ELSE IF Reply = "failure" THEN "unknown" ELSE "allowed"
    /\ checked' = network
    /\ UNCHANGED <<network, charged, safeCharge>>

PublishDefault ==
    /\ phase = "admission" /\ Reply = "change" /\ network = 0
    /\ network' = 1
    /\ UNCHANGED <<phase, passes, ack, checked, charged, safeCharge>>

Admit ==
    /\ phase = "admission" /\ phase' = "done"
    /\ charged' = (ack = "allowed" /\ (checked = network \/ Design = "stale"))
    /\ safeCharge' = (~charged' \/ (ack = "allowed" /\ checked = network))
    /\ UNCHANGED <<passes, ack, network, checked>>

Next == WorkerAttempt \/ Reconcile \/ PublishDefault \/ Admit
Spec == Init /\ [][Next]_vars /\ WF_vars(WorkerAttempt) /\ WF_vars(Reconcile) /\ WF_vars(Admit)

SafeAdmission == safeCharge
OnePass == passes <= 1
WorkerSettles == <>(phase = "done")
Recovers == <>charged
====
