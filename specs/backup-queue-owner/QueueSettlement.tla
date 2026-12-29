------------------------ MODULE QueueSettlement ------------------------
CONSTANT Broken, RetryLostReply
VARIABLES row, disk, memory, phase, resumedAgain
vars == <<row, disk, memory, phase, resumedAgain>>

Init ==
    /\ row = "held"
    /\ disk = "fresh"
    /\ memory = disk
    /\ phase = "idle"
    /\ resumedAgain = FALSE

Request ==
    /\ phase = "idle"
    /\ memory \in {"fresh", "retry"} \/ (Broken /\ memory = "unknown")
    /\ phase' = "attempt"
    /\ disk' = "unknown"
    /\ memory' = disk'
    /\ UNCHANGED <<row, resumedAgain>>

Release ==
    /\ phase = "attempt"
    /\ phase' = "save"
    /\ resumedAgain'  = (resumedAgain \/ row = "newPause")
    /\ row' = "running"
    /\ memory' = "settled"
    /\ UNCHANGED disk

\* The engine may have started the row before the reply was lost.
LostReply ==
    /\ phase = "attempt"
    /\ phase' = "save"
    /\ resumedAgain' = (resumedAgain \/ row = "newPause")
    /\ row' = "running"
    /\ memory' = IF RetryLostReply THEN "retry" ELSE "settled"
    /\ UNCHANGED disk

Refuse ==
    /\ phase = "attempt"
    /\ phase' = "save"
    /\ memory' = "retry"
    /\ UNCHANGED <<row, disk, resumedAgain>>

Checkpoint ==
    /\ phase = "save"
    /\ phase' = "idle"
    /\ disk' \in {memory, disk}
    /\ UNCHANGED <<row, memory, resumedAgain>>

Restart ==
    /\ phase' = "idle"
    /\ memory' = disk
    /\ UNCHANGED <<row, disk, resumedAgain>>

Pause ==
    /\ row = "running"
    /\ row' = "newPause"
    /\ UNCHANGED <<disk, memory, phase, resumedAgain>>

Next == Request \/ Release \/ LostReply \/ Refuse \/ Checkpoint \/ Restart \/ Pause
Spec == Init /\ [][Next]_vars
PauseWins == ~resumedAgain
KnownRefusalCanRetry == (phase = "idle" /\ memory = "retry") => ENABLED Request
UnknownCannotRelease == (phase = "idle" /\ memory = "unknown") => ~ENABLED Request
========================================================================
