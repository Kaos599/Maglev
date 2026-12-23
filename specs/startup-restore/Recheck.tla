----------------------------- MODULE Recheck -----------------------------
EXTENDS Admission

VARIABLE request
allVars == <<vars, request>>

Waiting == request # "none"
QueueRequest ==
    /\ ~Waiting
    /\ \/ /\ phase = "held" /\ request' = "poll"
       \/ /\ phase \in {"held", "gap"} /\ request' = "manual"
    /\ UNCHANGED vars

\* The old handle finishes checking before the poll. Its three verified
\* pieces fit, but a new check can invalidate all three at the same length.
PollFirst ==
    /\ phase = "held" /\ request = "poll" /\ spare = 1
    /\ phase' = "oldReady" /\ request' = "none"
    /\ verification' = "valid" /\ checked' = TRUE
    /\ UNCHANGED <<paused, repair, spare, running, imported, marked>>

\* Recheck owns the tick lock across removal, re-add and fresh admission.
BeginCheck ==
    /\ phase \in {"held", "oldReady"}
    /\ phase' = IF phase = "held" THEN "gap" ELSE "readmitGap"
    /\ checked' = FALSE /\ verification' = "checking"
    /\ UNCHANGED <<paused, repair, spare, running, imported, marked, request>>
Replace ==
    /\ phase \in {"gap", "releasedGap", "readmitGap"}
    /\ phase' \in CASE phase = "gap" -> {"checking", "absent"}
                     [] phase = "readmitGap" -> {"provisional", "absent"}
                     [] OTHER -> {"ready"}
    /\ UNCHANGED <<paused, repair, spare, verification, checked, running, imported, marked, request>>
FinishCheck ==
    /\ phase \in {"checking", "provisional"}
    /\ UNCHANGED spare
    /\ verification' \in {"valid", "invalid"}
    /\ checked' = (phase = "provisional" /\ (Design = "stale" \/ Room'))
    /\ phase' = IF phase = "provisional" THEN IF checked' THEN "ready" ELSE "denied"
                ELSE IF Design = "clear" THEN "ready" ELSE "blocked"
    /\ UNCHANGED <<paused, repair, running, imported, marked, request>>

\* The rejected request reads no handle while the tick lock is held.
ClearInGap ==
    /\ Design = "race" /\ Waiting /\ phase = "gap"
    /\ phase' = "releasedGap" /\ request' = "none"
    /\ UNCHANGED <<paused, repair, spare, verification, checked, running, imported, marked>>
\* A failed re-add releases the lock but still gives no basis for admission.
RequestAbsent ==
    /\ Waiting /\ phase = "absent" /\ request' = "none"
    /\ phase' = IF Design = "missing" THEN "ready" ELSE "absent"
    /\ UNCHANGED <<paused, repair, spare, verification, checked, running, imported, marked>>
\* Either caller may run as soon as the replacement exists. A still-checking handle
\* gets no credit for scanned pieces. Later retries can see more free space.
Retry ==
    /\ (phase \in {"blocked", "denied"} \/ (Waiting /\ phase = "checking"))
    /\ spare' \in {spare, Selected}
    /\ checked' = (Selected - Verified <= spare')
    /\ phase' = IF checked' THEN "ready" ELSE phase
    /\ request' = "none"
    /\ UNCHANGED <<paused, repair, verification, running, imported, marked>>

RecheckNext == (Next /\ UNCHANGED request) \/ QueueRequest \/ PollFirst \/ BeginCheck \/ Replace
               \/ FinishCheck \/ Retry \/ ClearInGap \/ RequestAbsent
RecheckInit == Init /\ repair /\ request = "none"
RecheckSpec == /\ RecheckInit
               /\ [][RecheckNext]_allVars
               /\ WF_allVars(Recover /\ UNCHANGED request)
               /\ WF_allVars(Admit /\ UNCHANGED request)
               /\ WF_allVars(BeginCheck) /\ WF_allVars(Replace)
               /\ WF_allVars(FinishCheck) /\ WF_allVars(RequestAbsent \/ (Waiting /\ Retry))
StillAdmitted == running => (checked /\ Room)
HandleRequired == /\ (phase = "ready" => checked)
                  /\ (phase = "denied" => ~Room)
CheckSettles == <>(phase \in {"paused", "blocked", "denied", "absent", "ready"})
PollSettles == Waiting ~> ~Waiting
=============================================================================
