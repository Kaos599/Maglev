---------------- MODULE Publication ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, entry, receipt, effect, mode, record, reused
vars == <<phase, entry, receipt, effect, mode, record, reused>>
\* One pathname, one foreign substitution and a durable identity for an owned file.
\* record is the resume record beside the part. Storage hands a deleted file's number to the next new file, so the
\* foreign one can have the owned one's device and inode (reused). Bound: only once the record is gone too, as when a
\* folder was cleaned. With the record still there a reused number can't be told from the part itself.
\* discard is Start over on a stopped row: the part is deleted, or left where it is and a free name taken.
\* An open descriptor continues to refer to its inode after a pathname changes.
Init == /\ phase = "check" /\ entry \in {"absent", "owned"}
        /\ receipt = (entry = "owned") /\ effect = "none"
        /\ mode \in {"fresh", "resume", "startover", "restart", "discard"}
        /\ record \in (IF entry = "owned" THEN BOOLEAN ELSE {FALSE}) /\ reused = FALSE
Known == receipt /\ (entry = "owned" \/ (entry = "foreign" /\ reused))
Proven == Known /\ (record \/ Design = "numberOnly")
Substitute == /\ phase # "done" /\ entry # "foreign"
              /\ entry' = "foreign" /\ record' \in {record, FALSE} /\ reused' \in (IF record' THEN {FALSE} ELSE BOOLEAN)
              /\ UNCHANGED <<phase, receipt, effect, mode>>
Check == /\ phase = "check" /\ phase' = "open"
         /\ UNCHANGED <<entry, receipt, effect, mode, record, reused>>
Open == /\ phase = "open" /\ phase' = "done"
        /\ IF mode \in {"fresh", "startover"}
              THEN IF entry = "absent" \/ Design = "truncate"
                   THEN /\ entry' = IF entry = "absent" THEN "owned" ELSE entry
                        /\ effect' = "write" /\ receipt' = TRUE
                   ELSE /\ effect' = "refused" /\ UNCHANGED <<entry, receipt>>
              ELSE IF Proven \/ Design = "unchecked"
                   THEN /\ effect' = (IF mode = "discard" THEN "delete" ELSE "write") /\ UNCHANGED <<entry, receipt>>
                   ELSE /\ effect' = "refused" /\ UNCHANGED <<entry, receipt>>
        /\ UNCHANGED <<mode, record, reused>>
Next == Substitute \/ Check \/ Open \/ (phase = "done" /\ UNCHANGED vars)
Safe == ~(entry = "foreign" /\ effect \in {"write", "delete"})
Spec == Init /\ [][Next]_vars
====================================================
