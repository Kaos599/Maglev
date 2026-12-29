------------------------ MODULE OptionsSoundRefresh ------------------------
\* The tap can start the refresh or arrive while one is already running.
CONSTANT Design
\* Both playlists and plain files can carry the same sound. "unknown" is a sound
\* the site names no language for. "shared" is one more: its address holds several
\* languages and the row doesn't say which.
Sounds == {"en", "enDescription", "de", "unknown", "shared"}
Named == Sounds \ {"unknown", "shared"}
\* What the row saves: a picture height, or a rung of Audio only.
Picks == {"1080p", "720p", "audio"}
Kind(p) == IF p = "audio" THEN "audio" ELSE "video"
\* The new row is what the person tapped. A named sound has to be the same one, in the
\* same kind of row. Where the site named none before and names none now, nothing has
\* changed that the person could have seen or could check, so the same pick goes on.
Same(a, p, b, q) ==
    \/ a \in Named /\ a = b /\ Kind(p) = Kind(q)
    \/ a = "unknown" /\ b = "unknown" /\ p = q
GoesOn(a, p, b, q) ==
    CASE Design = "silent" -> TRUE
      [] Design = "strict" -> a \in Named /\ Same(a, p, b, q)
      [] Design = "loose" -> Same(a, p, b, q) \/ (Kind(p) = Kind(q) /\ {a, b} \cap {"unknown", "shared"} # {})
      [] OTHER -> Same(a, p, b, q)
VARIABLES phase, queued, requested, wanted, chosen, pick, saved, savedPick, savedQueued, confirmed
vars == <<phase, queued, requested, wanted, chosen, pick, saved, savedPick, savedQueued, confirmed>>

Init == /\ phase \in {"stale", "checking"}
        /\ queued \in BOOLEAN
        /\ chosen \in Sounds /\ pick \in Picks
        /\ requested = "none" /\ wanted = "none" /\ confirmed = FALSE
        /\ saved = "none" /\ savedPick = "none" /\ savedQueued = FALSE

Tap == /\ phase \in {"stale", "checking"} /\ phase' = "waiting"
       /\ requested' = chosen /\ wanted' = pick
       /\ UNCHANGED <<queued, chosen, pick, saved, savedPick, savedQueued, confirmed>>

Refresh == /\ phase = "waiting"
           /\ chosen' \in Sounds /\ pick' \in Picks
           /\ phase' = IF GoesOn(requested, wanted, chosen', pick') THEN "ready" ELSE "review"
           /\ UNCHANGED <<requested, wanted, queued, saved, savedPick, savedQueued, confirmed>>

Confirm == /\ phase = "review" /\ phase' = "ready"
           /\ requested' = chosen /\ wanted' = pick /\ confirmed' = TRUE
           /\ UNCHANGED <<chosen, pick, queued, saved, savedPick, savedQueued>>

Start == /\ phase = "ready" /\ phase' = "added"
         /\ saved' = chosen /\ savedPick' = pick /\ savedQueued' = queued
         /\ UNCHANGED <<requested, wanted, chosen, pick, queued, confirmed>>

Spec == Init /\ [][Tap \/ Refresh \/ Confirm \/ Start]_vars
OnlyConfirmed == phase = "added" => saved = requested /\ savedQueued = queued
SameOrConfirmed == phase = "added" => confirmed \/ Same(requested, wanted, saved, savedPick)
NoExtraTap == phase = "review" => ~Same(requested, wanted, chosen, pick)
=============================================================================
