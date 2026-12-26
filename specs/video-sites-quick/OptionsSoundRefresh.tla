------------------------ MODULE OptionsSoundRefresh ------------------------
\* The tap can start the refresh or arrive while one is already running.
CONSTANT Design
\* Both playlists and plain files can carry the same sound. A missing language
\* gives no evidence of continuity, even when both reads lack it.
Sounds == {"en", "enDescription", "de", "unknown"}
Proven(a, b) == a # "unknown" /\ a = b
VARIABLES phase, queued, requested, chosen, saved, savedQueued, confirmed
vars == <<phase, queued, requested, chosen, saved, savedQueued, confirmed>>

Init == /\ phase \in {"stale", "checking"}
        /\ queued \in BOOLEAN
        /\ chosen \in Sounds /\ requested = "none" /\ confirmed = FALSE
        /\ saved = "none" /\ savedQueued = FALSE

Tap == /\ phase \in {"stale", "checking"} /\ phase' = "waiting"
       /\ requested' = chosen
       /\ UNCHANGED <<queued, chosen, saved, savedQueued, confirmed>>

Refresh == /\ phase = "waiting"
           /\ chosen' \in Sounds
           /\ phase' = IF Proven(requested, chosen') \/ Design = "silent"
                       THEN "ready" ELSE "review"
           /\ UNCHANGED <<requested, queued, saved, savedQueued, confirmed>>

Confirm == /\ phase = "review" /\ phase' = "ready"
           /\ requested' = chosen /\ confirmed' = TRUE
           /\ UNCHANGED <<chosen, queued, saved, savedQueued>>

Start == /\ phase = "ready" /\ phase' = "added"
         /\ saved' = chosen /\ savedQueued' = queued
         /\ UNCHANGED <<requested, chosen, queued, confirmed>>

Spec == Init /\ [][Tap \/ Refresh \/ Confirm \/ Start]_vars
OnlyConfirmed == phase = "added" => saved = requested /\ savedQueued = queued
ProofOrConfirmation == phase = "added" => confirmed \/ Proven(requested, saved)
NoExtraTap == phase = "review" => ~Proven(requested, chosen)
=============================================================================
