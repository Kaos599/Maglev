------------------------ MODULE LookupRetry ------------------------
\* engine/tick.rs removes A before aborting it. A retry reuses the same
\* hash, source and folder. Only the pending_tasks entry distinguishes B.
CONSTANT Design
VARIABLES owner, first, retry, row
vars == <<owner, first, retry, row>>
Init == /\ owner = "A" /\ first = "lookup" /\ retry = "none" /\ row = "pending"

Expire == /\ owner = "A" /\ first = "lookup"
          /\ owner' = "none" /\ row' = "expired"
          /\ UNCHANGED <<first, retry>>

Retry == /\ row = "expired"
         /\ owner' = "B" /\ row' = "pending" /\ retry' = "lookup"
         /\ UNCHANGED first

ResolveA == /\ first = "lookup" /\ row = "pending"
            /\ first' = IF owner = "A" \/ Design = "sameSource" THEN "saving" ELSE "stale"
            /\ UNCHANGED <<owner, retry, row>>

FailA == /\ first = "lookup" /\ row = "pending"
         /\ first' = "failed"
         /\ row' = IF owner = "A" \/ Design = "lateError" THEN "failed" ELSE row
         /\ UNCHANGED <<owner, retry>>

AbortA == /\ owner # "A" /\ first \in {"lookup", "saving", "stale"}
          /\ first' = IF first = "saving" THEN "orphan" ELSE "stopped"
          /\ UNCHANGED <<owner, retry, row>>

FinishB == /\ retry = "lookup" /\ row = "pending"
           /\ retry' = "ready" /\ row' = "ready"
           /\ UNCHANGED <<owner, first>>

Next == Expire \/ Retry \/ ResolveA \/ FailA \/ AbortA \/ FinishB \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(FinishB)
NoAbortedStore == first # "orphan"
RetryOwnsRow == owner = "B" => row # "failed"
OnlyCurrentPublishes == first = "saving" => owner = "A"
RetryCompletes == retry = "lookup" ~> retry = "ready"
=====================================================================
