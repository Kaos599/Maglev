----------------------- MODULE RestoreCommit -----------------------
CONSTANT Broken
VARIABLES issue, phase, disk, live, permission, credit, oldFile, partial
vars == <<issue, phase, disk, live, permission, credit, oldFile, partial>>
Init == /\ issue \in {"read", "cold", "stale", "alias", "full", "invalid", "ignore",
                     "write", "existing", "partial", "ok", "newFile"}
        /\ phase = "check" /\ disk = "local" /\ live = "local"
        /\ permission = FALSE /\ credit = FALSE /\ oldFile = TRUE /\ partial = FALSE
Blocked == issue \in {"read","cold","stale","alias","full","invalid"}
Check == /\ phase = "check"
         /\ phase' = CASE Blocked -> "failed"
                        [] issue = "existing" -> "failed"
                        [] issue \in {"partial","newFile"} -> "export"
                        [] OTHER -> "commit"
         /\ disk' = CASE issue = "stale" /\ Broken # "stale" -> "edited"
                       [] Blocked /\ Broken = issue -> "replaced"
                       [] OTHER -> disk
         /\ oldFile' = ~(issue = "existing" /\ Broken = "existing")
         /\ credit' = (Blocked /\ Broken = issue)
         /\ UNCHANGED <<issue, live, permission, partial>>
Commit == /\ phase = "commit"
          /\ disk' = IF issue = "ok" THEN "merged" ELSE disk
          /\ phase' = IF issue = "ok" \/ Broken = issue THEN "publish" ELSE "failed"
          /\ UNCHANGED <<issue, live, permission, credit, oldFile, partial>>
Publish == /\ phase = "publish" /\ live' = "merged" /\ credit' = TRUE /\ phase' = "done"
           /\ permission' = (Broken = "permission")
           /\ UNCHANGED <<issue, disk, oldFile, partial>>
Export == /\ phase = "export" /\ credit' = (issue = "newFile")
          /\ partial' = (issue = "partial" /\ Broken = "partial")
          /\ phase' = IF credit' THEN "done" ELSE "failed"
          /\ UNCHANGED <<issue, disk, live, permission, oldFile>>
Next == Check \/ Commit \/ Publish \/ Export \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Preserve == (Blocked /\ phase # "check") =>
    (~credit /\ disk = (IF issue = "stale" THEN "edited" ELSE "local"))
Durable == live = "merged" => disk = "merged"
Consent == ~permission
KeepFiles == oldFile /\ ~partial
Complete == phase \in {"failed","done"} => (credit = (issue \in {"ok","newFile"}))
=====================================================================
