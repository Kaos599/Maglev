--------------------------- MODULE Destination ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, free, observed, pending, service, unsafe, failed
vars == <<phase, free, observed, pending, service, unsafe, failed>>
\* One picked transfer. The default has space. The picked card starts full.
Init == /\ phase = "resume" /\ free = FALSE /\ observed = "unknown"
        /\ pending = FALSE /\ service = TRUE /\ unsafe = FALSE /\ failed = FALSE
Measure == /\ phase = "resume" /\ observed' = IF free THEN "room" ELSE "full"
           /\ UNCHANGED <<phase,free,pending,service,unsafe,failed>>
ReleaseSpace == /\ ~free /\ free' = TRUE
                /\ UNCHANGED <<phase,observed,pending,service,unsafe,failed>>
\* A different writer can fill the pick after the last periodic check.
Fill == /\ phase = "resume" /\ free /\ observed = "room"
        /\ free' = FALSE /\ observed' = IF Design = "stale" THEN observed ELSE "unknown"
        /\ UNCHANGED <<phase,pending,service,unsafe,failed>>
Resume == /\ phase = "resume"
          /\ (observed = "room" \/ Design = "default" \/ (Design = "startup" /\ observed = "unknown"))
          /\ phase' = "copy" /\ unsafe' = (~free \/ observed = "unknown")
          /\ pending' = TRUE
          /\ UNCHANGED <<free,observed,service,failed>>
Fail == /\ phase = "copy" /\ ~failed /\ failed' = TRUE /\ phase' = "timer"
        /\ service' = (Design # "stop") /\ UNCHANGED <<free,observed,pending,unsafe>>
Retry == /\ phase = "timer" /\ service /\ phase' = "copy"
         /\ UNCHANGED <<free,observed,pending,service,unsafe,failed>>
Publish == /\ phase = "copy" /\ phase' = "published"
           /\ UNCHANGED <<free,observed,pending,service,unsafe,failed>>
Restart == /\ phase \in {"resume","timer","published"}
           /\ phase' = IF phase = "timer" THEN "copy" ELSE phase
           /\ observed' = "unknown"
           /\ pending' = (pending /\ ~(Design = "lost" /\ phase = "published"))
           /\ service' = (phase # "published" \/ pending')
           /\ UNCHANGED <<free,unsafe,failed>>
Acknowledge == /\ phase = "published" /\ pending /\ service
               /\ phase' = "done" /\ pending' = FALSE /\ service' = FALSE
               /\ UNCHANGED <<free,observed,unsafe,failed>>
Next == (phase = "done" /\ UNCHANGED vars) \/ Measure \/ Fill \/ ReleaseSpace \/ Resume \/ Fail \/ Retry \/ Publish \/ Restart \/ Acknowledge
Spec == Init /\ [][Next]_vars /\ WF_vars(ReleaseSpace) /\ WF_vars(Measure)
        /\ SF_vars(Resume) /\ WF_vars(Retry) /\ WF_vars(Publish) /\ WF_vars(Acknowledge)
OwnSpace == ~unsafe
Owed == phase = "published" => pending /\ service
Covered == phase = "timer" => service
Delivered == <>(phase = "done")
=============================================================================
