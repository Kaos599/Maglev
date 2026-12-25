---- MODULE PendingImport ----
CONSTANT Design
VARIABLES kind, phase, saved, keep, file, paused
vars == <<kind, phase, saved, keep, file, paused>>

Init ==
    /\ kind \in {"import", "ordinary", "legacy"}
    /\ phase = "new" /\ saved = "absent" /\ keep = FALSE
    /\ file = "missing" /\ paused = FALSE

\* A SAF add records pause intent independently of the filesystem option.
SavePending ==
    /\ phase = "new" /\ phase' = "pending"
    /\ saved' = IF kind = "legacy" THEN "absent" ELSE IF kind = "import" THEN "keep" ELSE "create"
    /\ paused' = (kind = "import")
    /\ UNCHANGED <<kind, keep, file>>

\* The stored PendingAdd is read again before resolving metadata on restart.
Restart ==
    /\ phase = "pending" /\ phase' = "restored"
    /\ saved' = IF Design = "lost-on-restart" THEN "absent" ELSE saved
    /\ UNCHANGED <<kind, keep, file, paused>>

\* librqbit creates an empty placeholder for an included nonempty file
\* unless keep_missing_files asks it to leave the file absent.
Install ==
    /\ phase \in {"pending", "restored"} /\ phase' = "installed"
    /\ keep' = (saved = "keep" /\ Design # "lost-on-install")
    /\ file' = IF keep' THEN "missing" ELSE "placeholder"
    /\ UNCHANGED <<kind, saved, paused>>

\* The Android importer skips any pathname that already contains a file.
Import ==
    /\ kind = "import" /\ phase = "installed" /\ paused
    /\ phase' = "imported" /\ file' = IF file = "missing" THEN "payload" ELSE file
    /\ UNCHANGED <<kind, saved, keep, paused>>

Start ==
    /\ (phase = "installed" /\ ~paused) \/ phase = "imported"
    /\ phase' = "running" /\ paused' = FALSE
    /\ UNCHANGED <<kind, saved, keep, file>>

Next == SavePending \/ Restart \/ Install \/ Import \/ Start \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

ImportCanRead == (kind = "import" /\ phase = "installed") => file = "missing"
ImportBeforeStart == (kind = "import" /\ phase = "running") => file = "payload"
LegacyDefaultsToCreate == (kind = "legacy" /\ phase \in {"installed", "running"}) => ~keep
====
