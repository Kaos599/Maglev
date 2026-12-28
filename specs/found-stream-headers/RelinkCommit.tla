------------------------ MODULE RelinkCommit ------------------------
CONSTANT IgnoreWriteError
VARIABLES stored, current, reply, started
vars == <<stored, current, reply, started>>
Init ==
    /\ stored = "old" /\ current = stored
    /\ reply = "waiting" /\ started = FALSE

\* The new selection, verification flag and pause preference form one record.
Confirm(mode, saved) ==
    /\ current = "old"
    /\ stored' = IF saved THEN mode ELSE stored
    /\ current' = IF saved \/ IgnoreWriteError THEN mode ELSE current
    /\ reply' = IF current' = mode THEN "accepted" ELSE "refused"
    /\ UNCHANGED started

Run ==
    /\ current = "queued" /\ started' = TRUE
    /\ UNCHANGED <<current, stored, reply>>

Restart ==
    /\ current' = stored
    /\ UNCHANGED <<stored, reply, started>>

Next == (\E mode \in {"paused", "queued"}, saved \in BOOLEAN : Confirm(mode, saved))
        \/ Run \/ Restart
Spec == Init /\ [][Next]_vars
SavedBeforeUse ==
    /\ current = stored
    /\ (reply = "accepted" => stored # "old")
    /\ (reply = "refused" => current = "old")
    /\ (started => stored = "queued")
=====================================================================
