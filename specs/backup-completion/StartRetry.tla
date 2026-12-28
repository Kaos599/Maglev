-------------------------- MODULE StartRetry --------------------------
CONSTANT Broken
Transfers == {"torrent", "link", "queue"}
VARIABLES pending, credited
vars == <<pending, credited>>
Init == /\ pending = Transfers
        /\ credited = {}
Attempt(item, outcome) ==
    /\ item \in pending
    /\ pending' = IF outcome = "started" \/ Broken = "drop" THEN pending \ {item} ELSE pending
    /\ credited' = IF outcome = "started" \/ Broken = "credit" THEN credited \cup {item} ELSE credited
Next == \E item \in Transfers, outcome \in {"started", "held", "failed"}: Attempt(item, outcome)
Spec == Init /\ [][Next]_vars
NoEarlyCredit == pending \cap credited = {}
RetryUntilStarted == pending \cup credited = Transfers
=====================================================================
