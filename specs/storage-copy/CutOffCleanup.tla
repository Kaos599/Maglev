---------------- MODULE CutOffCleanup ----------------
CONSTANT IgnoreReservationFailure
VARIABLES available, destination, scratch, journal
vars == <<available, destination, scratch, journal>>

Init == /\ available \in BOOLEAN
        /\ destination \in {"missing", "empty", "complete", "unrelated"}
        /\ scratch \in BOOLEAN
        /\ journal = TRUE

\* While the directory is unavailable, keep the record for a later attempt.
Mount == /\ ~available /\ available' = TRUE
         /\ UNCHANGED <<destination, scratch, journal>>

Clean == /\ available /\ journal
         /\ scratch' \in {scratch, FALSE}
         /\ destination' \in (IF destination = "empty"
                                THEN {"empty", "missing"} ELSE {destination})
         /\ journal' = (scratch' \/ (destination' = "empty" /\ ~IgnoreReservationFailure))
         /\ UNCHANGED available

Spec == Init /\ [][Mount \/ Clean]_vars
KeepJournalForLeftovers == (~available \/ scratch \/ destination = "empty") => journal
====
