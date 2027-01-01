---------------------------- MODULE CarriedVideo ----------------------------
CONSTANT Design
VARIABLES phase, rows, carried, plays, sure, said
vars == <<phase, rows, carried, plays, sure, said>>
\* A page changes its address without loading again. "a" is the old view's video
\* and may be playing, "b" is another file of that view, "c" is the next video,
\* which can take over the same player. said is the player's last report since.
Init == /\ phase = "before" /\ rows = {"a", "b"} /\ carried = {}
        /\ plays \in {"a", "none"} /\ sure = FALSE /\ said = "nothing"

Kept == CASE Design = "clear" -> {}
          [] Design = "all" -> rows
          [] OTHER -> IF plays = "a" THEN {"a"} ELSE {}
\* resetPageState with the new address.
Change == /\ phase = "before" /\ phase' = "asked"
          /\ rows' = Kept /\ carried' = Kept
          /\ UNCHANGED <<plays, sure, said>>
Player == /\ phase # "before"
          /\ plays' \in (CASE plays = "a" -> {"paused", "c"}
                           [] plays = "paused" -> {"a", "c"}
                           [] OTHER -> {"c"})
          /\ UNCHANGED <<phase, rows, carried, sure, said>>
\* CarriedRows.plays. A pause is reported as nothing playing.
Report == /\ phase # "before" /\ said' = plays
          /\ sure' = (sure \/ plays = "a")
          /\ IF plays = "c" /\ Design # "keep"
             THEN rows' = (rows \ carried) \cup {"c"} /\ carried' = {}
             ELSE rows' = (IF plays = "c" THEN rows \cup {"c"} ELSE rows) /\ UNCHANGED carried
          /\ UNCHANGED <<phase, plays>>
\* CarriedRows.settle, when the time to answer is over.
Settle == /\ phase = "asked" /\ phase' = "settled"
          /\ rows' = (IF sure \/ Design = "trust" THEN rows ELSE rows \ carried)
          /\ UNCHANGED <<carried, plays, sure, said>>
Next == Change \/ Player \/ Report \/ Settle
Spec == Init /\ [][Next]_vars

PlayingKept == (phase = "asked" \/ (phase = "settled" /\ sure)) /\ plays = "a" => "a" \in rows
OldGone == phase # "before" => "b" \notin rows
MovedOn == said = "c" => "a" \notin rows
Answered == phase = "settled" /\ ~sure => "a" \notin rows
PauseKeeps == sure /\ said = "paused" => "a" \in rows
=============================================================================
