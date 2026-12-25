---- MODULE Lifetimes ----
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES started, previous, success, receipts, count
vars == <<started, previous, success, receipts, count>>
\* A pre-rollout finish, a new link, its later re-add and a torrent.
Keys == {"old","link","again","torrent"}
Baseline == {"old"}
Init == /\ started = Baseline /\ success = Baseline /\ receipts = Baseline
        /\ previous = {} /\ count = 4
Add(k) == /\ k \notin started /\ (k = "again" => "link" \in success)
          /\ started' = started \cup {k}
          /\ UNCHANGED <<previous,success,receipts,count>>
ObserveRunning(k) ==
    /\ k \in started /\ previous' = previous \cup {k}
    /\ UNCHANGED <<started,success,receipts,count>>
\* Durable success is recorded even if polling never saw this lifetime running.
Complete(k) == /\ k \in started /\ success' = success \cup {k}
               /\ UNCHANGED <<started,previous,receipts,count>>
ObserveFinished(k) ==
    /\ k \in success
    /\ LET credit == k \notin receipts /\ (Design # "edge" \/ k \in previous)
       IN /\ receipts' = IF credit THEN receipts \cup {k} ELSE receipts
          /\ count' = IF credit THEN count+1 ELSE count
    /\ previous' = previous \ {k}
    /\ UNCHANGED <<started,success>>
Restart == /\ previous' = {} /\ UNCHANGED <<started,success,receipts,count>>
Next == Restart \/ (\E k \in Keys : Add(k) \/ ObserveRunning(k) \/ Complete(k) \/ ObserveFinished(k))
Spec == Init /\ [][Next]_vars /\ (\A k \in Keys : WF_vars(ObserveFinished(k)))
Once == /\ Baseline \subseteq receipts /\ receipts \subseteq success
        /\ count = 4 + Cardinality(receipts \ Baseline)
FirstFinished == \A k \in success \ receipts :
    ENABLED (ObserveFinished(k) /\ count' = count+1)
EventuallyCounted == \A k \in Keys : (k \in success) ~> (k \in receipts)
====
