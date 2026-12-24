---- MODULE LocalTorrent ----
CONSTANT CheckOpen
VARIABLES readable, valid, mode, phase, alive, queued, grant, cached, cachePresent, confirmed, commitOK, stored
vars == <<readable, valid, mode, phase, alive, queued, grant, cached, cachePresent, confirmed, commitOK, stored>>
CanOpen == IF cached THEN cachePresent ELSE readable

Init == /\ readable \in BOOLEAN /\ valid \in BOOLEAN
        /\ mode \in {"download", "queue", "noCard", "open"}
        /\ cached \in BOOLEAN /\ cachePresent \in BOOLEAN /\ commitOK \in BOOLEAN /\ stored = FALSE
        /\ phase = "incoming" /\ alive = TRUE /\ queued = FALSE /\ grant = FALSE /\ confirmed = FALSE
Dismiss == /\ phase = "incoming" /\ alive /\ alive' = FALSE
           /\ UNCHANGED <<readable, valid, mode, phase, queued, grant, cached, cachePresent, confirmed, commitOK, stored>>
Localize == /\ phase = "incoming"
            /\ phase' = IF ~alive THEN "closed" ELSE IF CheckOpen /\ ~CanOpen THEN (IF commitOK THEN "pick" ELSE "handoffFailed") ELSE "parse"
            /\ queued' = (alive /\ CheckOpen /\ ~CanOpen /\ mode = "queue")
            /\ stored' = (alive /\ CheckOpen /\ ~CanOpen /\ commitOK)
            /\ UNCHANGED <<readable, valid, mode, alive, grant, cached, cachePresent, confirmed, commitOK>>
Resolve == /\ phase = "parse"
           /\ phase' = IF CanOpen /\ valid THEN "add" ELSE "invalid"
           /\ UNCHANGED <<readable, valid, mode, alive, queued, grant, cached, cachePresent, confirmed, commitOK, stored>>
ChooseReplacement == /\ phase = "pick" /\ phase' = "replacement" /\ confirmed' = TRUE
                     /\ UNCHANGED <<readable, valid, mode, alive, queued, grant, cached, cachePresent, commitOK, stored>>
RetrySave == /\ phase = "handoffFailed" /\ phase' = "pick" /\ stored' = TRUE
             /\ UNCHANGED <<readable, valid, mode, alive, queued, grant, cached, cachePresent, confirmed, commitOK>>
Next == Dismiss \/ Localize \/ Resolve \/ ChooseReplacement \/ RetrySave \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Localize) /\ WF_vars(Resolve)
PickUnreadable == ~CanOpen => phase # "parse" /\ phase # "add"
Correct == <> (IF ~alive THEN phase = "closed" ELSE IF ~CanOpen THEN phase \in {"pick", "replacement", "handoffFailed"} ELSE IF valid THEN phase = "add" ELSE phase = "invalid")
NoExpiredGrant == ~grant
QueueRetained == phase = "pick" => (queued = (mode = "queue"))
ExplicitChoice == phase = "replacement" => confirmed
FailedWriteStaysVisible == phase = "handoffFailed" => alive /\ ~stored
====
