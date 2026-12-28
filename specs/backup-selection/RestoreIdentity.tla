------------------------ MODULE RestoreIdentity ------------------------
CONSTANT Broken
VARIABLES phase, listed, detail, record, exported, stats, local, selection, download
vars == <<phase, listed, detail, record, exported, stats, local, selection, download>>
Init == /\ phase = "read"
        /\ listed \in {"first", "second"} /\ detail \in {"first", "second"}
        /\ record \in {"same", "unknown"}
        /\ exported = FALSE /\ stats = FALSE /\ local = "original"
        /\ selection = "unknown" /\ download = "unprocessed"
Export == /\ phase = "read" /\ phase' = "restored"
          /\ exported' = (listed = detail \/ Broken = "identity")
          /\ stats' = (exported' /\ (record = "same" \/ Broken = "stats"))
          /\ local' = IF Broken = "local" THEN "normalized" ELSE local
          /\ selection' = IF Broken = "selection" THEN "all" ELSE "none"
          /\ download' = IF Broken = "query" THEN "skipped" ELSE "added"
          /\ UNCHANGED <<listed, detail, record>>
Next == Export \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
SameInstance == exported => listed = detail
KnownRecord == stats => record = "same"
KeepLocal == local = "original"
NoBroaden == selection # "all"
KeepQuery == download # "skipped"
=============================================================================
