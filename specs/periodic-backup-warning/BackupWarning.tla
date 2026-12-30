------------------------------ MODULE BackupWarning ------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES enabled, revision, lease, attempt, failed, expected
vars == <<enabled, revision, lease, attempt, failed, expected>>

Init ==
  /\ enabled = FALSE /\ revision = 1
  /\ lease = 0 /\ attempt = FALSE /\ failed = FALSE /\ expected = FALSE

Configure ==
  /\ revision < 3
  /\ revision' = revision + 1 /\ enabled' \in BOOLEAN
  /\ attempt' = FALSE
  /\ failed' = IF Broken /\ attempt THEN TRUE ELSE failed
  /\ UNCHANGED <<lease, expected>>

Claim ==
  /\ enabled /\ lease = 0
  /\ lease' = revision /\ attempt' = TRUE
  /\ UNCHANGED <<enabled, revision, failed, expected>>

Finish(saved) ==
  /\ lease # 0 /\ lease' = 0
  /\ attempt' = FALSE
  /\ failed' = IF attempt /\ lease = revision THEN ~saved ELSE failed
  /\ expected' = IF lease = revision THEN ~saved ELSE expected
  /\ UNCHANGED <<enabled, revision>>

\* Process death is noticed on the next journal access and resolves a current attempt as failed.
Idle == /\ revision = 3 /\ ~enabled /\ lease = 0 /\ UNCHANGED vars
Next == Idle \/ Configure \/ Claim \/ Finish(TRUE) \/ Finish(FALSE)
Spec == Init /\ [][Next]_vars
AccurateWarning == failed = expected
=============================================================================
