---- MODULE Delivery ----
EXTENDS Naturals
CONSTANT Design
VARIABLES kind, path, phase, key, journal, receipt, count, restarted
vars == <<kind, path, phase, key, journal, receipt, count, restarted>>
fixed == <<kind, path, restarted>>
Staged == path \in {"internal", "externalChild"}
Init ==
    /\ kind \in {"link", "torrent"}
    /\ path \in {"internal", "externalChild", "lookalike"}
    /\ phase = "new" /\ key = "unknown" /\ journal = FALSE
    /\ receipt = "none" /\ count = 0 /\ restarted = FALSE
Complete ==
    /\ phase = "new"
    /\ LET wait == Staged \/ Design = "suffix"
       IN /\ phase' = IF wait THEN "waiting" ELSE "direct"
          /\ receipt' = IF wait THEN "none" ELSE "pending"
    /\ UNCHANGED <<fixed, key, journal, count>>
Poll(result) ==
    /\ phase \in {"waiting", "verified"} /\ key # "bound"
    /\ key' = result
    /\ UNCHANGED <<fixed, phase, journal, receipt, count>>
Verify ==
    /\ Staged /\ phase = "waiting" /\ key # "unknown"
    /\ phase' = IF key = "missing" /\ Design = "missing" THEN "closed" ELSE "verified"
    /\ UNCHANGED <<fixed, key, journal, receipt, count>>
Publish(local, native) ==
    /\ phase = "verified" /\ key = "bound"
    /\ journal' = local /\ receipt' = IF native THEN "pending" ELSE "none"
    /\ phase' = IF local \/ native \/ Design = kind THEN "closed" ELSE "verified"
    /\ UNCHANGED <<fixed, key, count>>
Persist == Publish(TRUE, TRUE) \/ Publish(TRUE, FALSE) \/ Publish(FALSE, TRUE)
Replay ==
    /\ journal /\ receipt = "none" /\ receipt' = "pending"
    /\ UNCHANGED <<fixed, phase, key, journal, count>>
Commit ==
    /\ receipt = "pending" /\ count' = 1
    /\ UNCHANGED <<fixed, phase, key, journal, receipt>>
Ack ==
    /\ receipt = "pending" /\ (count = 1 \/ Design = "early")
    /\ receipt' = "acked" /\ journal' = FALSE
    /\ UNCHANGED <<fixed, phase, key, count>>
Restart ==
    /\ restarted = FALSE /\ restarted' = TRUE /\ key' = "unknown"
    /\ UNCHANGED <<kind, path, phase, journal, receipt, count>>
Next == Complete \/ Poll("missing") \/ Poll("bound") \/ Verify \/ Persist
        \/ Publish(FALSE, FALSE) \/ Replay \/ Commit \/ Ack \/ Restart
        \/ (receipt = "acked" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Complete) /\ WF_vars(Poll("bound"))
        /\ WF_vars(Verify) /\ WF_vars(Persist) /\ WF_vars(Replay)
        /\ WF_vars(Commit) /\ WF_vars(Ack)
DirectReady == ~Staged => phase \in {"new", "direct"}
CleanupHasProof == phase = "closed" => journal \/ receipt # "none"
VerifiedFirst == Staged /\ receipt # "none" => phase = "closed"
CommittedFirst == receipt = "acked" => count = 1
EventuallyDelivered == <>(receipt = "acked" /\ count = 1)
====
