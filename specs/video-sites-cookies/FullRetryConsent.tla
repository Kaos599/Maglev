------------------------- MODULE FullRetryConsent -------------------------
EXTENDS Naturals

(* A queue's one-time consent is a revocable grant, not the site's name or a
   saved boolean. A full or completed queue parks the grant; retry activates
   only a grant still present. Queue and grant writes are separate. A restart
   reconciles a grant with the persisted queue before any retry or read. *)
CONSTANT Design
VARIABLES queue, grant, consent, originalYes, phase, alive, cookieWrittenFor
vars == <<queue, grant, consent, originalYes, phase, alive, cookieWrittenFor>>

Init ==
  /\ queue = "running" /\ phase = "idle" /\ alive = TRUE
  /\ originalYes \in BOOLEAN /\ consent = originalYes /\ cookieWrittenFor = "none"
  /\ grant = IF originalYes THEN "active" ELSE "none"

TypeOK ==
  /\ queue \in {"running", "waitingNetwork", "full", "done", "stopped", "deleted"}
  /\ grant \in {"none", "active", "parked"}
  /\ consent \in BOOLEAN /\ originalYes \in BOOLEAN
  /\ phase \in {"idle", "close", "retry"} /\ alive \in BOOLEAN
  /\ cookieWrittenFor \in {"none", "running", "waitingNetwork", "full", "done"}

End ==
  /\ alive /\ queue = "running" /\ phase = "idle"
  /\ queue' \in {"full", "done"} /\ phase' = "close"
  /\ UNCHANGED <<grant, consent, originalYes, alive, cookieWrittenFor>>

Park ==
  /\ alive /\ phase = "close"
  /\ grant' = IF grant = "active" THEN "parked" ELSE grant
  /\ phase' = "idle"
  /\ UNCHANGED <<queue, consent, originalYes, alive, cookieWrittenFor>>

Revoke ==
  /\ alive /\ grant # "none"
  /\ grant' = "none" /\ consent' = FALSE
  /\ UNCHANGED <<queue, originalYes, phase, alive, cookieWrittenFor>>

Stop ==
  /\ alive /\ queue \in {"running", "waitingNetwork"} /\ phase = "idle"
  /\ queue' = "stopped" /\ grant' = "none" /\ consent' = FALSE
  /\ UNCHANGED <<originalYes, phase, alive, cookieWrittenFor>>

Dismiss ==
  /\ alive /\ queue \in {"full", "done", "stopped"}
  /\ queue' = "deleted" /\ grant' = "none" /\ consent' = FALSE /\ phase' = "idle"
  /\ UNCHANGED <<originalYes, alive, cookieWrittenFor>>

BeginRetry ==
  /\ alive /\ queue \in {"full", "done"} /\ phase = "idle"
  /\ grant' = IF grant = "parked" \/ (Design = "staleFlag" /\ originalYes)
               THEN "active" ELSE grant
  /\ phase' = "retry"
  /\ UNCHANGED <<queue, consent, originalYes, alive, cookieWrittenFor>>

FinishRetry ==
  /\ alive /\ phase = "retry" /\ queue \in {"full", "done"}
  /\ queue' = "running" /\ phase' = "idle"
  /\ UNCHANGED <<grant, consent, originalYes, alive, cookieWrittenFor>>

RetryFails ==
  /\ alive /\ phase = "retry" /\ queue \in {"full", "done"}
  /\ grant' = IF grant = "active" THEN "parked" ELSE grant
  /\ phase' = "idle"
  /\ UNCHANGED <<queue, consent, originalYes, alive, cookieWrittenFor>>

Kill == /\ alive /\ alive' = FALSE /\ UNCHANGED <<queue, grant, consent, originalYes, phase, cookieWrittenFor>>
Restart ==
  /\ ~alive /\ alive' = TRUE /\ phase' = "idle"
  /\ grant' = CASE queue = "waitingNetwork" /\ Design = "lostWaiting" -> "none"
                  [] queue \in {"full", "done"} /\ grant = "active" -> "parked"
                  [] OTHER -> grant
  /\ UNCHANGED <<queue, consent, originalYes, cookieWrittenFor>>

WaitForNetwork ==
  /\ alive /\ queue = "running" /\ phase = "idle" /\ queue' = "waitingNetwork"
  /\ UNCHANGED <<grant, consent, originalYes, phase, alive, cookieWrittenFor>>

NetworkBack ==
  /\ alive /\ queue = "waitingNetwork" /\ queue' = "running"
  /\ UNCHANGED <<grant, consent, originalYes, phase, alive, cookieWrittenFor>>

Read ==
  /\ alive /\ grant = "active"
  /\ (queue = "running" \/ (Design = "terminalRead" /\ queue \in {"done", "full"}))
  /\ cookieWrittenFor' = queue
  /\ UNCHANGED <<queue, grant, consent, originalYes, phase, alive>>

Next == End \/ Park \/ Revoke \/ Stop \/ Dismiss \/ BeginRetry \/ FinishRetry \/ RetryFails
        \/ WaitForNetwork \/ NetworkBack \/ Read \/ Kill \/ Restart
Spec == Init /\ [][Next]_vars
ConsentNotLost == consent => grant # "none"
NoRevokedConsent == grant # "none" => consent
NoInventedConsent == grant # "none" => originalYes
OnlyRunningReads == cookieWrittenFor \in {"none", "running"}
=============================================================================
