--------------------------- MODULE QueueRepair ---------------------------
CONSTANT Design
VARIABLES entry, phase, disclosed, same, started
vars == <<entry, phase, disclosed, same, started>>
Init == /\ entry \in {"direct", "queueRepick"} /\ phase = "preview"
        /\ disclosed = FALSE /\ same = TRUE /\ started = FALSE

\* Assume a deferred torrent which was active and still has room.
Offer == /\ phase = "preview" /\ phase' = "offer"
         /\ disclosed' = (entry = "queueRepick" /\ Design # "silent")
         /\ UNCHANGED <<entry, same, started>>
Cancel == /\ phase \in {"offer", "failed", "restarting"} /\ phase' = IF phase = "restarting" THEN "cancelledRestart" ELSE "cancelled"
          /\ UNCHANGED <<entry, disclosed, same, started>>
Replace == /\ phase = "offer" /\ same /\ same' = FALSE
           /\ UNCHANGED <<entry, phase, disclosed, started>>
Confirm == /\ phase = "offer" /\ phase' = "confirmed" /\ started' = same
           /\ UNCHANGED <<entry, disclosed, same>>
AddStopped == /\ phase = "offer" /\ phase' = "failed"
              /\ UNCHANGED <<entry, disclosed, same, started>>
BeginRestart == /\ phase = "failed" /\ phase' = "restarting"
                /\ UNCHANGED <<entry, disclosed, same, started>>
RestartReply == /\ phase = "restarting" /\ phase' = "confirmed" /\ started' = same
                /\ UNCHANGED <<entry, disclosed, same>>
LateCallback == /\ (phase = "cancelled" /\ Design = "late-tap") \/ (phase = "cancelledRestart" /\ Design = "late-restart")
                /\ started' = same /\ UNCHANGED <<entry, phase, disclosed, same>>
Next == Offer \/ Cancel \/ Replace \/ Confirm \/ AddStopped \/ BeginRestart \/ RestartReply \/ LateCallback
Spec == Init /\ [][Next]_vars
Informed == started => (same /\ phase = "confirmed" /\ (entry = "queueRepick" => disclosed))
=========================================================================
