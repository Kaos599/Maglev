----------------------- MODULE CreationReceiptRollback -----------------------
\* One Real-Debrid create is already reserved. Its acknowledged ID is saved
\* before probing or rolling it back. Model one restart, one targeted recovery
\* attempt and at most one fresh submission. The account and target stay fixed.
CONSTANT Design
VARIABLES phase, savedId, originalExists, absenceConfirmed, restarted, retried
vars == <<phase, savedId, originalExists, absenceConfirmed, restarted, retried>>

Init ==
    /\ phase = "creating"
    /\ savedId = "none"
    /\ originalExists = FALSE
    /\ absenceConfirmed = FALSE
    /\ restarted = FALSE
    /\ retried = FALSE

Created ==
    /\ phase = "creating"
    /\ phase' = "picking"
    /\ savedId' = "original"
    /\ originalExists' = TRUE
    /\ UNCHANGED <<absenceConfirmed, restarted, retried>>

PickRefused ==
    /\ phase = "picking"
    /\ phase' = "rollbackQueued"
    /\ UNCHANGED <<savedId, originalExists, absenceConfirmed, restarted, retried>>

SendRollback ==
    /\ phase = "rollbackQueued"
    /\ phase' = "rollbackSent"
    /\ UNCHANGED <<savedId, originalExists, absenceConfirmed, restarted, retried>>

\* A permission veto never sends a delete.
RollbackVeto ==
    /\ phase = "rollbackQueued"
    /\ phase' = "recoverable"
    /\ UNCHANGED <<savedId, originalExists, absenceConfirmed, restarted, retried>>

\* A lost answer may hide a successful delete or a transfer that is still present.
RollbackUnconfirmed(applied) ==
    /\ phase = "rollbackSent"
    /\ phase' = "recoverable"
    /\ savedId' = IF Design = "dropId" THEN "none" ELSE savedId
    /\ originalExists' = (originalExists /\ ~applied)
    /\ UNCHANGED <<absenceConfirmed, restarted, retried>>

\* A targeted successful delete or targeted already-gone answer.
RollbackConfirmed ==
    /\ phase = "rollbackSent"
    /\ phase' = "recoverable"
    /\ savedId' = "none"
    /\ originalExists' = FALSE
    /\ absenceConfirmed' = TRUE
    /\ UNCHANGED <<restarted, retried>>

Restart ==
    /\ ~restarted
    /\ phase \in {"rollbackSent", "recoverable"}
    /\ phase' = "recoverable"
    /\ restarted' = TRUE
    /\ IF phase = "rollbackSent" THEN originalExists' \in {originalExists, FALSE}
                                 ELSE UNCHANGED originalExists
    /\ UNCHANGED <<savedId, absenceConfirmed, retried>>

RecoverTarget ==
    /\ phase = "recoverable"
    /\ savedId = "original"
    /\ ~retried
    /\ phase' = "rollbackQueued"
    /\ retried' = TRUE
    /\ UNCHANGED <<savedId, originalExists, absenceConfirmed, restarted>>

SubmitAgain ==
    /\ phase = "recoverable"
    /\ (absenceConfirmed \/ (Design = "replayOnRestart" /\ restarted))
    /\ phase' = "submittedAgain"
    /\ UNCHANGED <<savedId, originalExists, absenceConfirmed, restarted, retried>>

SettleRollback == RollbackVeto \/ RollbackUnconfirmed(FALSE) \/ RollbackUnconfirmed(TRUE)
                  \/ RollbackConfirmed
Next == Created \/ PickRefused \/ SendRollback \/ SettleRollback \/ Restart
        \/ RecoverTarget \/ SubmitAgain
Spec == Init /\ [][Next]_vars
        /\ WF_vars(Created) /\ WF_vars(PickRefused) /\ WF_vars(SettleRollback)
        /\ WF_vars(SubmitAgain)

KeepCreatedID == phase # "creating" /\ ~absenceConfirmed => savedId = "original"
NoDuplicateSubmit == phase = "submittedAgain" => ~originalExists
SubmitNeedsConfirmation == phase = "submittedAgain" => absenceConfirmed
Settles == <>(phase \in {"recoverable", "submittedAgain"})
ResumeAfterConfirmedRollback == absenceConfirmed ~> (phase = "submittedAgain")
=============================================================================
