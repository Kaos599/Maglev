---- MODULE RemovalReplay ----
CONSTANT Design
VARIABLES flow, row, state, finished, erased
vars == <<flow, row, state, finished, erased>>

Init == /\ flow \in {"bridge", "startup", "notice"}
        /\ row = "selected" /\ finished = FALSE /\ erased = FALSE
        /\ state = IF flow = "notice" THEN "waiting" ELSE "stopped"

Replace == /\ state = "stopped" /\ row = "selected"
           /\ row' = "replacement" /\ UNCHANGED <<flow, state, finished, erased>>

Restart == /\ state = "stopped" /\ state' = "restarted"
           /\ UNCHANGED <<flow, row, finished, erased>>

SettleBridge == /\ state = "restarted" /\ state' = "answered"
                /\ erased' = (row = "replacement" /\ ((flow = "bridge" /\ Design = "replay") \/
                                                       (flow = "startup" /\ Design = "defer")))
                /\ UNCHANGED <<flow, row, finished>>

CompleteTorrent == /\ flow = "notice" /\ state \in {"waiting", "ready"} /\ ~finished
                   /\ finished' = TRUE /\ UNCHANGED <<flow, row, state, erased>>

Release == /\ state = "waiting"
           /\ state' = IF Design = "drop" THEN "abandoned" ELSE "ready"
           /\ UNCHANGED <<flow, row, finished, erased>>

FinishNotice == /\ state = "ready" /\ state' = "answered"
                /\ erased' = (~finished \/ Design = "late-finish")
                /\ UNCHANGED <<flow, row, finished>>

Next == Replace \/ Restart \/ SettleBridge \/ CompleteTorrent \/ Release \/ FinishNotice
Spec == Init /\ [][Next]_vars
             /\ WF_vars(Restart) /\ WF_vars(SettleBridge) /\ WF_vars(Release) /\ WF_vars(FinishNotice)
NoReplayOnReplacement == flow # "notice" => ~erased
KeepFinishedNotice == flow = "notice" /\ finished => ~erased
ReleasedNoticeSettles == flow = "notice" ~> state = "answered"
====
