---- MODULE ResumeBody ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, bytes, offset, mode, owner, accepted, room
vars == <<phase, bytes, offset, mode, owner, accepted, room>>

Init == /\ phase = "headers"
        /\ mode \in {"single", "bounded"}
        /\ room \in {3, 4}
        /\ bytes = "partial" /\ offset = "saved"
        /\ owner = "current" /\ accepted = FALSE

Headers == /\ phase = "headers" /\ phase' = "waiting"
           /\ bytes' = IF Design = "eager" /\ mode = "single" THEN "empty" ELSE bytes
           /\ offset' = IF Design = "eager" THEN "zero" ELSE offset
           /\ UNCHANGED <<mode, owner, accepted, room>>

Read == /\ phase \in {"waiting", "quiet"}
        /\ phase' \in {"broken", "stalled", "overrun"}
                       \cup (IF room >= 8 - 4 THEN {"staged", "stageFailed"} ELSE {"full"})
                       \cup (IF phase = "waiting" THEN {"quiet"} ELSE {})
        /\ UNCHANGED <<bytes, offset, mode, owner, accepted, room>>

Interrupt == /\ phase \in {"waiting", "quiet", "staged", "reset", "flushing"}
             /\ owner = "current"
             /\ owner' \in {"paused", "cancelled", "replaced"}
             /\ UNCHANGED <<phase, bytes, offset, mode, accepted, room>>

MayMutate == owner = "current" \/ (Design = "stateOnly" /\ owner = "replaced")

Publish == /\ phase = "staged" /\ MayMutate
           /\ phase' = "reset" /\ accepted' = TRUE
           /\ offset' = "zero" /\ bytes' = "resized"
           /\ UNCHANGED <<mode, owner, room>>

ResetFailed == /\ phase = "staged" /\ owner = "current"
               /\ phase' = "failed"
               /\ UNCHANGED <<bytes, offset, mode, owner, accepted, room>>

Write == /\ phase = "reset" /\ MayMutate
         /\ phase' \in {"finished", "flushing"}
         /\ bytes' = "replacement" /\ UNCHANGED offset
         /\ UNCHANGED <<mode, owner, accepted, room>>

Checkpoint == /\ phase = "flushing" /\ MayMutate
              /\ phase' = "backoff"
              /\ offset' = IF Design = "memoryOnly" THEN offset ELSE "new"
              /\ UNCHANGED <<bytes, mode, owner, accepted, room>>

Terminal == /\ owner # "current" \/ phase \in {"failed", "broken", "stalled", "overrun",
                                             "full", "stageFailed", "finished", "backoff"}
            /\ UNCHANGED vars

Next == Headers \/ Interrupt \/ (owner = "current" /\ Read) \/ Publish \/ ResetFailed \/ Write \/ Checkpoint \/ Terminal
Spec == Init /\ [][Next]_vars
SavedBeforeRetry == phase = "backoff" => offset = "new"
KeepPartial == ~accepted => (bytes = "partial" /\ offset = "saved")
RoomForRemainder == /\ (accepted => room >= 4)
                    /\ (phase = "full" => room < 4)
StopWins == [][owner # "current" => UNCHANGED <<bytes, offset>>]_vars
====
