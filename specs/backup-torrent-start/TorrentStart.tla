----------------------------- MODULE TorrentStart -----------------------------
CONSTANT Broken
VARIABLES row, pending, credited, admitted, settled, unavailable, stale, refusedAtPublication
vars == <<row, pending, credited, admitted, settled, unavailable, stale, refusedAtPublication>>

Targets == {1, 2}
Ready == {"paused", "pending-magnet"}
NoOp == {"released", "stop-when-done", "staging-freed-at-stop"}
Missing == {"deleted", "replaced", "expired-identity"}
Retryable == {"held", "error", "rechecking", "publishing", "staged-import"}
States == Ready \cup NoOp \cup Missing \cup Retryable

Init ==
    /\ row \in [Targets -> States \ {"publishing", "rechecking", "staged-import"}]
    /\ pending = Targets
    /\ credited = {}
    /\ admitted = {}
    /\ settled = {}
    /\ unavailable = {}
    /\ stale = {}
    /\ refusedAtPublication = {}

Resume(id) ==
    LET state == row[id]
        starts == state \in Ready
        gone == state \in Missing
        unavailableReply == gone \/ (Broken = "recheck-unavailable" /\ state = "rechecking")
                            \/ (Broken = "publication-not-found" /\ state = "publishing")
                            \/ (Broken = "staging-not-found" /\ state = "staged-import")
        done == unavailableReply \/ state \notin Retryable
        startReply == starts \/ (Broken = "false-start" /\ state \in NoOp)
    IN /\ id \in pending
       /\ row' = IF starts THEN [row EXCEPT ![id] = "released"] ELSE row
       /\ credited' = IF startReply THEN credited \cup {id} ELSE credited
       /\ admitted' = IF starts THEN admitted \cup {id} ELSE admitted
       /\ settled' = IF done THEN settled \cup {id} ELSE settled
       /\ stale' = IF gone THEN stale \cup {id} ELSE stale
       /\ unavailable' = IF unavailableReply THEN unavailable \cup {id} ELSE unavailable
       /\ refusedAtPublication' = IF state = "publishing" /\ ~done
                                     THEN refusedAtPublication \cup {id} ELSE refusedAtPublication
       /\ pending' = IF done /\ ~(gone /\ Broken = "sticky-stale")
                        THEN pending \ {id} ELSE pending

Recover(id) ==
    /\ id \in pending
    /\ row[id] \in Retryable
    /\ row' = [row EXCEPT ![id] = "paused"]
    /\ UNCHANGED <<pending, credited, admitted, settled, unavailable, stale, refusedAtPublication>>

BeginChange(id) ==
    /\ id \in pending
    /\ row[id] \in {"pending-magnet", "paused"}
    /\ IF row[id] = "pending-magnet"
          THEN row' = [row EXCEPT ![id] = "publishing"]
          ELSE \E change \in {"rechecking", "staged-import"}:
                 row' = [row EXCEPT ![id] = change]
    /\ UNCHANGED <<pending, credited, admitted, settled, unavailable, stale, refusedAtPublication>>

Next == \E id \in Targets : Resume(id) \/ Recover(id) \/ BeginChange(id)
Spec == Init /\ [][Next]_vars

AccurateStartCredit == credited = admitted
TerminalReceiptsRetired == settled \cap pending = {}
UnsettledReceiptsRetryable == pending = Targets \ settled
UnavailableIsSeparate == unavailable = stale /\ unavailable \cap credited = {}
PublicationTraceAbsent == refusedAtPublication \cap admitted = {}
=============================================================================
