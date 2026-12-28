---- MODULE RestoreIndividual ----
CONSTANT Revoke
VARIABLES stage, armed, resumedAgain
vars == <<stage, armed, resumedAgain>>
Init == /\ stage = "refused"
        /\ armed = TRUE
        /\ resumedAgain = FALSE
IndividualResume == /\ stage = "refused"
                    /\ stage' = "running"
                    /\ armed' = ~Revoke
                    /\ UNCHANGED resumedAgain
IndividualPause == /\ stage = "running"
                   /\ stage' = "manual-pause"
                   /\ armed' = ~Revoke
                   /\ UNCHANGED resumedAgain
GroupRetry == /\ armed
               /\ stage \in {"refused", "manual-pause"}
               /\ stage' = "complete"
               /\ resumedAgain' = (stage = "manual-pause")
               /\ UNCHANGED armed
Next == IndividualResume \/ IndividualPause \/ GroupRetry
Spec == Init /\ [][Next]_vars
PauseWins == ~resumedAgain
====
