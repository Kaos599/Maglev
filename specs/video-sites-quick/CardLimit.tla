----------------------------- MODULE CardLimit -----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES reason, queue, first, second, probe, restarted, card
vars == <<reason, queue, first, second, probe, restarted, card>>

\* SpaceCheck for two known sizes. The second fits if the disk has room.
Init == /\ reason \in {"limit", "space"}
        /\ queue = "running" /\ first = "waiting" /\ second = "waiting"
        /\ probe = FALSE /\ restarted = FALSE /\ card = "shown"

Read == /\ queue = "running" /\ first = "waiting" /\ ~probe
        /\ probe' = TRUE
        /\ UNCHANGED <<reason, queue, first, second, restarted, card>>
Settle == /\ probe /\ queue = "running"
          /\ IF reason = "space" \/ Design = "stopAll"
                THEN /\ queue' = "full" /\ first' = "no_space" /\ second' = "no_space"
                ELSE /\ first' = "FILE_TOO_LARGE" /\ UNCHANGED <<queue, second>>
          /\ probe' = FALSE /\ UNCHANGED <<reason, restarted, card>>
Continue == /\ queue = "running" /\ first = "FILE_TOO_LARGE"
            /\ second' = "added" /\ queue' = "done"
            /\ UNCHANGED <<reason, first, probe, restarted, card>>
Stop == /\ queue = "running" /\ queue' = "stopped"
        /\ first' = IF first = "waiting" THEN "stopped" ELSE first
        /\ second' = "stopped" /\ probe' = FALSE
        /\ UNCHANGED <<reason, restarted, card>>
Restart == /\ ~restarted /\ restarted' = TRUE /\ probe' = FALSE
           /\ UNCHANGED <<reason, queue, first, second, card>>
\* Independent Quick card with the same admission answer.
Tap == /\ card = "shown"
       /\ card' \in IF reason = "limit" /\ Design # "override"
                     THEN {"options"} ELSE {"options", "free", "anyway", "queue"}
       /\ UNCHANGED <<reason, queue, first, second, probe, restarted>>
Finished == /\ queue # "running" /\ card # "shown" /\ UNCHANGED vars
Next == Finished \/ Read \/ Settle \/ Continue \/ Stop \/ Restart \/ Tap
Spec == Init /\ [][Next]_vars /\ WF_vars(Read) /\ WF_vars(Settle) /\ WF_vars(Continue)
Correct == /\ (reason = "limit" => (queue # "full" /\ card \in {"shown", "options"}))
           /\ (queue = "full" => first = "no_space" /\ second = "no_space")
           /\ (queue = "done" => reason = "limit" /\ first = "FILE_TOO_LARGE" /\ second = "added")
           /\ (queue = "stopped" => second = "stopped")
Progress == <>(queue # "running")
=============================================================================
