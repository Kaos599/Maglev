---- MODULE SourceChoiceRecovery ----
CONSTANT DropPending
VARIABLES disk, pending, requested, seen, readable, writable, completed, restarted
vars == <<disk, pending, requested, seen, readable, writable, completed, restarted>>
Init == /\ disk \in {"on", "off"} /\ pending = "none" /\ requested = "none" /\ seen = "unknown"
        /\ readable = FALSE /\ writable = FALSE /\ completed = FALSE /\ restarted = FALSE
Toggle == /\ requested = "none" /\ pending' = (IF disk = "on" THEN "off" ELSE "on") /\ requested' = pending'
          /\ UNCHANGED <<disk, seen, readable, writable, completed, restarted>>
Recover == /\ pending # "none" /\ ~readable
           /\ readable' = TRUE /\ writable' \in BOOLEAN
           /\ UNCHANGED <<disk, pending, requested, seen, completed, restarted>>
AllowWrites == /\ readable /\ ~writable /\ writable' = TRUE
               /\ UNCHANGED <<disk, pending, requested, seen, readable, completed, restarted>>
Refresh == /\ pending # "none" /\ readable /\ writable /\ ~completed
           /\ disk' = (IF DropPending THEN disk ELSE pending)
           /\ seen' = disk'
           /\ pending' = "none" /\ completed' = TRUE
           /\ UNCHANGED <<requested, readable, writable, restarted>>
Restart == /\ completed /\ ~restarted /\ restarted' = TRUE /\ seen' = disk
           /\ UNCHANGED <<disk, pending, requested, readable, writable, completed>>
Next == Toggle \/ Recover \/ AllowWrites \/ Refresh \/ Restart
Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ WF_vars(Refresh)
RestartKeepsChoice == restarted => seen = requested
AcknowledgedChoice == completed => disk = requested
RecoveryFlushes == (pending # "none" /\ readable /\ writable) ~> completed
====
