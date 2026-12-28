---- MODULE TorrentReply ----
CONSTANT KeepUncertain
VARIABLES phase, pending, replay
vars == <<phase, pending, replay>>
Init == /\ phase = "initial"
        /\ pending = TRUE
        /\ replay = FALSE
LoseReply == /\ phase = "initial"
             /\ phase' = "uncertain"
             /\ pending' = KeepUncertain
             /\ UNCHANGED replay
Refuse == /\ phase = "initial"
           /\ phase' = "refused"
           /\ UNCHANGED <<pending, replay>>
ManualPause == /\ phase = "uncertain"
                /\ phase' = "manual-pause"
                /\ UNCHANGED <<pending, replay>>
Retry == /\ pending
         /\ phase \in {"refused", "manual-pause"}
         /\ phase' = "finished"
         /\ pending' = FALSE
         /\ replay' = (phase = "manual-pause")
Next == LoseReply \/ Refuse \/ ManualPause \/ Retry
Spec == Init /\ [][Next]_vars
NoUncertainReplay == ~replay
====
