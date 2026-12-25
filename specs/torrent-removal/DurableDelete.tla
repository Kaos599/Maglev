------------------------ MODULE DurableDelete ------------------------
CONSTANT Design
VARIABLES live, saved, files, stage
vars == <<live, saved, files, stage>>

TypeOK ==
    /\ live \in BOOLEAN /\ saved \in BOOLEAN /\ files \in BOOLEAN
    /\ stage \in {"idle", "waiting", "failed", "cancelled", "done"}

Init == /\ live = TRUE /\ saved = TRUE /\ files = TRUE /\ stage = "idle"

Start ==
    /\ stage = "idle" /\ stage' = "waiting"
    /\ live' = (Design = "durableFirst")
    /\ UNCHANGED <<saved, files>>

StoreFails ==
    /\ stage = "waiting"
    /\ stage' = IF Design = "ignoresFailure" THEN "done" ELSE "failed"
    /\ files' = IF Design = "ignoresFailure" THEN FALSE ELSE files
    /\ UNCHANGED <<live, saved>>

CallerCancels ==
    /\ stage = "waiting" /\ stage' = "cancelled"
    /\ UNCHANGED <<live, saved, files>>

StoreCommits ==
    /\ stage = "waiting" /\ stage' = "done"
    /\ live' = FALSE /\ saved' = FALSE /\ files' = FALSE

Next == Start \/ StoreFails \/ CallerCancels \/ StoreCommits
Spec == Init /\ [][Next]_vars

FailedRemovalKeepsTorrent == stage = "failed" => live /\ saved /\ files
CancelledRemovalKeepsTorrent == stage = "cancelled" => live /\ saved /\ files
RemovedTorrentStaysRemoved == stage = "done" => ~live /\ ~saved /\ ~files
=======================================================================
