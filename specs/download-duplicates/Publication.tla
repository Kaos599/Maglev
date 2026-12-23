---------------- MODULE Publication ----------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, entry, receipt, effect, mode
vars == <<phase, entry, receipt, effect, mode>>
\* One pathname, one foreign substitution and a durable identity for an owned file.
\* An open descriptor continues to refer to its inode after a pathname changes.
Init == /\ phase = "check" /\ entry \in {"absent", "owned"}
        /\ receipt = (entry = "owned") /\ effect = "none"
        /\ mode \in {"fresh", "resume", "startover", "restart"}
Substitute == /\ phase # "done" /\ entry # "foreign"
              /\ entry' = "foreign" /\ UNCHANGED <<phase, receipt, effect, mode>>
Check == /\ phase = "check" /\ phase' = "open"
         /\ UNCHANGED <<entry, receipt, effect, mode>>
Open == /\ phase = "open" /\ phase' = "done"
        /\ IF mode \in {"fresh", "startover"}
              THEN IF entry = "absent" \/ Design = "truncate"
                   THEN /\ entry' = IF entry = "absent" THEN "owned" ELSE entry
                        /\ effect' = "write" /\ receipt' = TRUE
                   ELSE /\ effect' = "refused" /\ UNCHANGED <<entry, receipt>>
              ELSE IF (entry = "owned" /\ receipt) \/ Design = "unchecked"
                   THEN /\ effect' = "write" /\ UNCHANGED <<entry, receipt>>
                   ELSE /\ effect' = "refused" /\ UNCHANGED <<entry, receipt>>
        /\ UNCHANGED mode
Next == Substitute \/ Check \/ Open \/ (phase = "done" /\ UNCHANGED vars)
Safe == ~(entry = "foreign" /\ effect = "write")
Spec == Init /\ [][Next]_vars
====================================================
