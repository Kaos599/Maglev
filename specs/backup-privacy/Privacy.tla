---------------------------- MODULE Privacy ----------------------------
CONSTANT Broken
VARIABLES phase, session, evidence, file, rows, totals, notice
vars == <<phase, session, evidence, file, rows, totals, notice>>

\* The same host list may contain a temporary change even after a failed
\* journal write. An ordinary preference is independent of that list.
Init == /\ phase = "read"
        /\ session \in {"normal", "private", "lostJournal"}
        /\ evidence \in {"public", "restricted", "readded", "refinished", "unknown", "legacy", "unselected"}
        /\ file = {} /\ rows = FALSE /\ totals = FALSE /\ notice = FALSE
ListAndDetailPublic == evidence \notin {"restricted", "unknown", "unselected"}
SameAdd == evidence \notin {"readded", "refinished"}
Write == /\ phase = "read" /\ phase' = "file"
         /\ file' = {"preference", "ordinaryQuery"}
                    \cup (IF Broken = "live" /\ session # "normal" THEN {"privateHost"} ELSE {})
                    \cup (IF Broken = "secret" THEN {"cookie"} ELSE {})
         /\ rows' = (ListAndDetailPublic /\ evidence # "legacy" /\ (SameAdd \/ Broken = "hash"))
         /\ totals' = TRUE /\ notice' = (Broken # "silent")
         /\ UNCHANGED <<session, evidence>>
\* Legacy input can claim noSite = 0 or statsRedacted, without a matching
\* public transfer. A restricted alias also disqualifies a duplicate.
Read == /\ phase = "file" /\ phase' = "restore"
        /\ LET old == evidence \in {"legacy", "restricted"}
               fileRow == rows \/ old
               verified == ~old /\ SameAdd /\ ListAndDetailPublic
            IN rows' = (fileRow /\ (verified \/ Broken = "trust"))
        /\ UNCHANGED <<session, evidence, file, totals, notice>>
Next == Write \/ Read \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
PrivateSitesStayLocal == "privateHost" \notin file
NoCredentials == "cookie" \notin file
PublicOnly == rows => evidence = "public"
Disclosed == totals => notice
Preserved == phase # "read" => totals /\ {"preference", "ordinaryQuery"} \subseteq file
                               /\ (evidence = "public" => rows)
=============================================================================
