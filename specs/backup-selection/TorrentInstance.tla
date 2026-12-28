-------------------------- MODULE TorrentInstance --------------------------
CONSTANT Broken
VARIABLES generation, live, disk, observed, record, recordPublic, exported, stats
vars == <<generation, live, disk, observed, record, recordPublic, exported, stats>>
Init == /\ generation = 1 /\ live = 1 /\ disk = 1 /\ observed = 0
        /\ record \in {0, 1} /\ recordPublic \in BOOLEAN
        /\ exported = FALSE /\ stats = FALSE
Observe == /\ ~exported /\ ~stats /\ live # 0 /\ observed' = live
           /\ UNCHANGED <<generation, live, disk, record, recordPublic, exported, stats>>
Remove == /\ ~exported /\ ~stats /\ live # 0 /\ generation = 1 /\ live' = 0 /\ disk' = 0
          /\ UNCHANGED <<generation, observed, record, recordPublic, exported, stats>>
Add == /\ ~exported /\ ~stats /\ live = 0 /\ generation = 1
       /\ generation' = 2 /\ live' = (IF Broken = "reuse" THEN 1 ELSE 2) /\ disk' = live'
       /\ UNCHANGED <<observed, record, recordPublic, exported, stats>>
Restart == /\ ~exported /\ ~stats /\ live' = disk
           /\ UNCHANGED <<generation, disk, observed, record, recordPublic, exported, stats>>
Export == /\ observed # 0 /\ live # 0
          /\ exported' = (observed = live \/ Broken = "trust")
          /\ stats' = (exported' /\ ((record = live /\ recordPublic) \/ Broken = "history"))
          /\ UNCHANGED <<generation, live, disk, observed, record, recordPublic>>
Next == Observe \/ Remove \/ Add \/ Restart \/ Export \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Matching == exported => observed = live
PublicRecord == stats => record = live /\ recordPublic
NoReuse == generation = 2 /\ live # 0 => live = 2
=============================================================================
