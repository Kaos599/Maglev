----------------------- MODULE QueueRecoveryReview -----------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES store, grant, consent, stop, cleanup, other, accountRead, ordinary, accountFailure, bulk
vars == <<store, grant, consent, stop, cleanup, other, accountRead, ordinary, accountFailure, bulk>>

Init == /\ store \in BOOLEAN /\ grant \in BOOLEAN /\ consent = grant
        /\ stop = "idle" /\ cleanup = "idle" /\ other = "waiting" /\ accountRead = FALSE
        /\ ordinary \in BOOLEAN /\ accountFailure \in BOOLEAN /\ bulk = FALSE

Stop == /\ stop \in {"idle", "failed"}
        /\ stop' = IF store \/ Broken = "silent" THEN "done" ELSE "failed"
        /\ grant' = IF store THEN FALSE ELSE grant
        /\ consent' = IF store THEN FALSE ELSE consent
        /\ accountRead' = IF store THEN FALSE ELSE accountRead
        /\ UNCHANGED <<store, cleanup, other, ordinary, accountFailure, bulk>>
Recover == /\ ~store /\ store' = TRUE
           /\ UNCHANGED <<grant, consent, stop, cleanup, other, accountRead, ordinary, accountFailure, bulk>>
End == /\ cleanup = "idle" /\ cleanup' = IF store THEN "done" ELSE "pending"
       /\ UNCHANGED <<store, grant, consent, stop, other, accountRead, ordinary, accountFailure, bulk>>
Cleanup == /\ cleanup = "pending" /\ store /\ cleanup' = "done"
           /\ UNCHANGED <<store, grant, consent, stop, other, accountRead, ordinary, accountFailure, bulk>>
NextQueue == /\ other = "waiting" /\ cleanup # "idle"
             /\ other' = IF cleanup = "pending" /\ Broken = "stall" THEN "waiting" ELSE "ran"
             /\ UNCHANGED <<store, grant, consent, stop, cleanup, accountRead, ordinary, accountFailure, bulk>>
Show == /\ bulk' = ordinary /\ UNCHANGED <<store, grant, consent, stop, cleanup, other, accountRead, ordinary, accountFailure>>
Retry == /\ bulk /\ accountRead' = (grant \/ Broken = "invent")
         /\ UNCHANGED <<store, grant, consent, stop, cleanup, other, ordinary, accountFailure, bulk>>
Next == Stop \/ Recover \/ End \/ Cleanup \/ NextQueue \/ Show \/ Retry
Spec == Init /\ [][Next]_vars /\ WF_vars(NextQueue)
TruthfulStop == stop = "done" => ~grant
NoUnconsentedRead == accountRead => consent
OtherContinues == (cleanup = "pending" /\ other = "waiting") ~> (other = "ran")
=============================================================================
