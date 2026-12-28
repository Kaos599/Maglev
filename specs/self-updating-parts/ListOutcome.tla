--------------------------- MODULE ListOutcome ---------------------------
CONSTANT Broken
VARIABLES phase, db, journal, pending, expected, writable, backup
vars == <<phase, db, journal, pending, expected, writable, backup>>
Durable == IF journal # "empty" THEN journal ELSE db
Init == /\ phase = "due" /\ db = "empty" /\ journal = "empty"
        /\ pending = "empty" /\ expected = "empty"
        /\ writable \in BOOLEAN /\ backup \in BOOLEAN
Start == /\ phase = "due" /\ (writable \/ backup \/ Broken = "start")
         /\ phase' = IF writable \/ backup THEN "request" ELSE "unprotected"
         /\ UNCHANGED <<db, journal, pending, expected, writable, backup>>
\* The main database can fail after a successful preflight.
Change == /\ phase # "restart"
          /\ writable' \in BOOLEAN /\ backup' \in BOOLEAN
          /\ UNCHANGED <<phase, db, journal, pending, expected>>
Save(value) ==
    IF writable /\ (journal = "empty" \/ backup)
    THEN /\ db' = value /\ journal' = "empty" /\ pending' = "empty"
    ELSE IF backup
         THEN /\ journal' = value /\ UNCHANGED db /\ pending' = "empty"
         ELSE /\ UNCHANGED <<db, journal>> /\ pending' = value
Observe == /\ phase = "request" /\ phase' = "draining" /\ expected' = "failed"
           /\ IF Broken = "late" \/ (Broken = "drop" /\ ~writable /\ backup)
              THEN UNCHANGED <<db, journal, pending>>
              ELSE Save("failed")
           /\ UNCHANGED <<writable, backup>>
Drain == /\ phase = "draining" /\ phase' = "done"
         /\ UNCHANGED <<db, journal, pending, expected, writable, backup>>
TapSuccess == /\ phase = "done" /\ phase' = "manual" /\ expected' = "success"
              /\ IF Broken = "stale" /\ ~writable /\ backup
                 THEN /\ UNCHANGED <<db, journal>> /\ pending' = "empty"
                 ELSE Save("success")
              /\ UNCHANGED <<writable, backup>>
Flush == /\ pending # "empty" /\ phase # "restart" /\ Save(pending)
         /\ UNCHANGED <<phase, expected, writable, backup>>
Restart == /\ phase \in {"draining", "done", "manual"} /\ phase' = "restart"
           /\ UNCHANGED <<db, journal, pending, expected, writable, backup>>
\* The sibling can be running while this row waits for writable storage.
Skip == /\ phase = "due" /\ ~writable /\ ~backup /\ phase' = "sibling"
        /\ UNCHANGED <<db, journal, pending, expected, writable, backup>>
FinishSibling == /\ phase = "sibling"
                 /\ phase' = IF Broken = "credit" /\ (writable \/ backup) THEN "charged" ELSE "deferred"
                 /\ UNCHANGED <<db, journal, pending, expected, writable, backup>>
Next == Skip \/ FinishSibling \/ Start \/ Change \/ Observe \/ Drain \/ TapSuccess \/ Flush \/ Restart
Spec == Init /\ [][Next]_vars
SiblingCredit == phase # "charged"
WritableStart == phase # "unprotected"
RestartDelay == (phase = "restart" /\ expected = "failed" /\ pending = "empty") => Durable = "failed"
ManualClear == (phase = "restart" /\ expected = "success" /\ pending = "empty") => Durable = "success"
PendingLatest == pending # "empty" => pending = expected
==========================================================================
