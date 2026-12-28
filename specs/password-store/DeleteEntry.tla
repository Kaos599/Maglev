--------------------------- MODULE DeleteEntry ---------------------------
(* Names denote entire documents. "other" can have the same revision and
   even omit the same row. "local" is a later write by this vault. *)
CONSTANT Broken
VARIABLES phase, disk, expected, durable, overwritten, wrongSync
vars == <<phase, disk, expected, durable, overwritten, wrongSync>>
Init == /\ phase = "unlock" /\ disk = "reviewed" /\ expected = "reviewed"
        /\ durable = FALSE /\ overwritten = FALSE /\ wrongSync = FALSE
Disturb == /\ phase \in {"unlock", "pending", "sync"} /\ disk = expected
           /\ disk' \in {"other", "missing", "unreadable", "restored"}
           /\ UNCHANGED <<phase, expected, durable, overwritten, wrongSync>>
Delete(ok) ==
    /\ phase = "unlock"
    /\ IF disk = expected \/ Broken = "cache"
       THEN /\ overwritten' = (disk # expected)
            /\ disk' = "removed" /\ expected' = disk' /\ durable' = ok
            /\ phase' = IF ok THEN "done" ELSE "pending"
       ELSE /\ phase' = "refused" /\ UNCHANGED <<disk, expected, durable, overwritten>>
    /\ UNCHANGED wrongSync
LocalSave(ok) ==
    /\ phase = "pending" /\ disk = "removed"
    /\ disk' = "local" /\ expected' = disk' /\ durable' = ok
    /\ UNCHANGED <<phase, overwritten, wrongSync>>
Retry ==
    /\ phase = "pending"
    /\ phase' = IF disk # expected /\ Broken # "blind" THEN "refused"
                ELSE IF durable THEN "done" ELSE "sync"
    /\ wrongSync' = (phase' = "sync" /\ disk # expected)
    /\ UNCHANGED <<disk, expected, durable, overwritten>>
Sync(ok) ==
    /\ phase = "sync" /\ durable' = ok
    /\ phase' = IF ~ok THEN "failed"
                ELSE IF disk = expected \/ Broken = "once" THEN "done" ELSE "refused"
    /\ UNCHANGED <<disk, expected, overwritten, wrongSync>>
(* A refused retry which found the original row never removes it. A fresh
   decision and unlock can target that restored document. *)
ReviewAgain ==
    /\ phase = "refused" /\ disk = "restored" /\ expected \in {"removed", "local"}
    /\ phase' = "unlock" /\ expected' = disk /\ durable' = FALSE
    /\ UNCHANGED <<disk, overwritten, wrongSync>>
Next == ReviewAgain \/ Disturb \/ Retry \/ (\E ok \in BOOLEAN : Delete(ok) \/ LocalSave(ok) \/ Sync(ok)) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
PreserveDisk == ~overwritten
CheckBeforeSync == ~wrongSync
ConfirmOnlyCurrent == phase = "done" => (durable /\ disk = expected /\ expected \in {"removed", "local"})
AllowValid == phase = "refused" => disk # expected
=============================================================================
