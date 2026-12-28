--------------------------- MODULE ArchiveCopies ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES present, phase, calls, admitted, skipped, failed
vars == <<present, phase, calls, admitted, skipped, failed>>

Init == /\ present \in BOOLEAN
        /\ phase = "plan" /\ calls = 0 /\ admitted = 0 /\ skipped = 0 /\ failed = 0

Plan == /\ phase = "plan"
        /\ phase' = IF present THEN "done" ELSE "await"
        /\ skipped' = IF present THEN 2 ELSE IF Broken = "early" THEN 1 ELSE 0
        /\ UNCHANGED <<present, calls, admitted, failed>>

Answer(ok) == /\ phase = "await"
              /\ phase' = "done"
              /\ calls' = IF ~ok /\ Broken = "repeat" THEN 2 ELSE 1
              /\ admitted' = IF ok THEN 1 ELSE 0
              /\ skipped' = IF ok THEN 1 ELSE skipped
              /\ failed' = IF ok THEN 0 ELSE 2 - skipped
              /\ UNCHANGED present

Spec == Init /\ [][Plan \/ Answer(TRUE) \/ Answer(FALSE)]_vars
ProofBeforeSkip == skipped > 0 => (present \/ admitted = 1)
OneAttempt == calls <= 1 /\ (present => calls = 0)
EveryCopyReported == phase = "done" => admitted + skipped + failed = 2
=============================================================================
