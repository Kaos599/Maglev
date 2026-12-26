------------------------- MODULE FullRetryConsent -------------------------
EXTENDS Naturals

(* A queue's one-time consent is a revocable grant, not the site's name or a
   saved boolean. A full or completed queue parks the grant; retry activates
   only a grant still present. Queue and grant writes are separate. A restart
   reconciles a grant with the persisted queue before any retry or read. *)
CONSTANT Broken
VARIABLES queue, grant, consent, originalYes, phase, alive
vars == <<queue, grant, consent, originalYes, phase, alive>>

Init ==
  /\ queue = "running" /\ phase = "idle" /\ alive = TRUE
  /\ originalYes \in BOOLEAN /\ consent = originalYes
  /\ grant = IF originalYes THEN "active" ELSE "none"

TypeOK ==
  /\ queue \in {"running", "full", "done", "stopped", "deleted"}
  /\ grant \in {"none", "active", "parked"}
  /\ consent \in BOOLEAN /\ originalYes \in BOOLEAN
  /\ phase \in {"idle", "close", "retry"} /\ alive \in BOOLEAN

End ==
  /\ alive /\ queue = "running" /\ phase = "idle"
  /\ queue' \in {"full", "done"} /\ phase' = "close"
  /\ UNCHANGED <<grant, consent, originalYes, alive>>

Park ==
  /\ alive /\ phase = "close"
  /\ grant' = IF grant = "active" THEN "parked" ELSE grant
  /\ phase' = "idle"
  /\ UNCHANGED <<queue, consent, originalYes, alive>>

Revoke ==
  /\ alive /\ grant # "none"
  /\ grant' = "none" /\ consent' = FALSE
  /\ UNCHANGED <<queue, originalYes, phase, alive>>

Stop ==
  /\ alive /\ queue = "running" /\ phase = "idle"
  /\ queue' = "stopped" /\ grant' = "none" /\ consent' = FALSE
  /\ UNCHANGED <<originalYes, phase, alive>>

Dismiss ==
  /\ alive /\ queue \in {"full", "done", "stopped"}
  /\ queue' = "deleted" /\ grant' = "none" /\ consent' = FALSE /\ phase' = "idle"
  /\ UNCHANGED <<originalYes, alive>>

BeginRetry ==
  /\ alive /\ queue \in {"full", "done"} /\ phase = "idle"
  /\ grant' = IF grant = "parked" \/ (Broken /\ originalYes)
               THEN "active" ELSE grant
  /\ phase' = "retry"
  /\ UNCHANGED <<queue, consent, originalYes, alive>>

FinishRetry ==
  /\ alive /\ phase = "retry" /\ queue \in {"full", "done"}
  /\ queue' = "running" /\ phase' = "idle"
  /\ UNCHANGED <<grant, consent, originalYes, alive>>

RetryFails ==
  /\ alive /\ phase = "retry" /\ queue \in {"full", "done"}
  /\ grant' = IF grant = "active" THEN "parked" ELSE grant
  /\ phase' = "idle"
  /\ UNCHANGED <<queue, consent, originalYes, alive>>

Kill == /\ alive /\ alive' = FALSE /\ UNCHANGED <<queue, grant, consent, originalYes, phase>>
Restart ==
  /\ ~alive /\ alive' = TRUE /\ phase' = "idle"
  /\ grant' = IF queue \in {"full", "done"} /\ grant = "active" THEN "parked" ELSE grant
  /\ UNCHANGED <<queue, consent, originalYes>>

Next == End \/ Park \/ Revoke \/ Stop \/ Dismiss \/ BeginRetry \/ FinishRetry \/ RetryFails \/ Kill \/ Restart
Spec == Init /\ [][Next]_vars
ConsentNotLost == consent => grant # "none"
NoRevokedConsent == grant # "none" => consent
NoInventedConsent == grant # "none" => originalYes
=============================================================================
