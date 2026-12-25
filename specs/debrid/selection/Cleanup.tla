---- MODULE Cleanup ----
CONSTANT Design
VARIABLES key, checked, request, proof, phase, enabled, retried
vars == <<key, checked, request, proof, phase, enabled, retried>>
Init == /\ key = "A" /\ checked = "" /\ request = "" /\ enabled = TRUE /\ retried = FALSE
        /\ proof \in {"created", "existing", "incomplete"}
        /\ phase = "cleaning"
Eligible == proof = "created" /\ enabled /\ key # ""
Ask == /\ phase = "cleaning" /\ Eligible /\ checked = "" /\ request = ""
       /\ request' = key
       /\ UNCHANGED <<key, checked, proof, phase, enabled, retried>>
Reply == /\ request # "" /\ request' = ""
         /\ checked' = IF request = key THEN request ELSE ""
         /\ UNCHANGED <<key, proof, phase, enabled, retried>>
Open == phase \in {"cleaning", "paced"}
Change == /\ Open /\ key = "A" /\ key' \in {"B", ""} /\ checked' = ""
          /\ UNCHANGED <<request, proof, phase, enabled, retried>>
Keep == /\ Open /\ enabled /\ enabled' = FALSE
        /\ UNCHANGED <<key, checked, request, proof, phase, retried>>
Authorized == Eligible /\ key = "A" /\ checked = "A"
Finish == /\ phase = "cleaning"
          /\ (~Eligible \/ checked # "" \/ Design = "skip")
          /\ phase' = IF Authorized THEN "paced" ELSE "kept"
          /\ UNCHANGED <<key, checked, request, proof, enabled, retried>>
\* A refused first send leaves one provider retry waiting for a slot.
Refused == /\ phase = "paced" /\ Authorized /\ ~retried /\ retried' = TRUE
           /\ UNCHANGED <<key, checked, request, proof, phase, enabled>>
Dispatch == /\ phase = "paced"
            /\ phase' = IF Authorized \/ Design = "early" \/ (retried /\ Design = "retry")
                        THEN "removed" ELSE "kept"
            /\ UNCHANGED <<key, checked, request, proof, enabled, retried>>
Next == Ask \/ Reply \/ Change \/ Keep \/ Finish \/ Refused \/ Dispatch \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask) /\ WF_vars(Reply) /\ WF_vars(Finish) /\ WF_vars(Dispatch)
Owned == phase = "removed" => Eligible /\ checked = "A" /\ key = "A"
NoLostCleanup == phase = "kept" => ~Eligible \/ key # "A"
Progress == <>~Open
====
