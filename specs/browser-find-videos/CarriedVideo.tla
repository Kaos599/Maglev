---------------------------- MODULE CarriedVideo ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, rows, carried, plays, sure, said, mine, left
vars == <<phase, rows, carried, plays, sure, said, mine, left>>
\* A page changes its address without loading again. "a" is the old view's video
\* and may be playing, "b" is another file of that view, "c" is the next video,
\* which can take over the same player. said is the player's last report since.
\* mine: the new view asked for "a" itself. The address can change twice.
Init == /\ phase = "before" /\ rows = {"a", "b"} /\ carried = {} /\ mine = FALSE
        /\ plays \in {"a", "none"} /\ sure = FALSE /\ said = "nothing" /\ left = 2

\* What plays, and what came along before, for its frame may not have answered yet.
Kept == CASE Design = "clear" -> {}
          [] Design = "all" -> rows
          [] OTHER -> IF \/ phase = "before" /\ plays = "a"
                         \/ said = "a"
                         \/ "a" \in carried /\ Design # "twice"
                      THEN rows \cap {"a"} ELSE {}
\* resetPageState with the new address. The second change is one under the same
\* player. A frame that did not answer in time has lost its row for good.
Change == /\ left > 0
          /\ phase = "before" \/ (plays \in {"a", "paused"} /\ (phase = "asked" \/ sure))
          /\ phase' = "asked" /\ rows' = Kept /\ carried' = Kept
          /\ sure' = FALSE /\ said' = "nothing" /\ mine' = FALSE /\ left' = left - 1
          /\ UNCHANGED plays
Player == /\ phase # "before"
          /\ plays' \in (CASE plays = "a" -> {"paused", "c"}
                           [] plays = "paused" -> {"a", "c"}
                           [] OTHER -> {"c"})
          /\ UNCHANGED <<phase, rows, carried, sure, said, mine, left>>
\* CarriedRows.plays. A pause is reported as nothing playing.
Report == /\ phase # "before" /\ said' = plays
          /\ sure' = (sure \/ (plays = "a" /\ phase = "asked"))
          /\ IF plays = "c" /\ Design # "keep"
             THEN rows' = (rows \ (IF mine THEN {} ELSE carried)) \cup {"c"} /\ carried' = {}
             ELSE rows' = (IF plays = "c" THEN rows \cup {"c"} ELSE rows) /\ UNCHANGED carried
          /\ UNCHANGED <<phase, plays, mine, left>>
\* FoundTracker.add of a row that came along: it is the new view's own from now on.
Ask == /\ phase # "before" /\ rows' = rows \cup {"a"} /\ mine' = TRUE
       /\ UNCHANGED <<phase, carried, plays, sure, said, left>>
\* The new view asks for many playlists. playingRows holds the carried ones too.
Crowd == /\ phase = "asked" /\ Design = "crowd" /\ rows' = rows \ {"a"}
         /\ UNCHANGED <<phase, carried, plays, sure, said, mine, left>>
\* CarriedRows.settle and FoundTracker.dropMoved, when the time to answer is over.
Settle == /\ phase = "asked" /\ phase' = "settled"
          /\ rows' = (IF sure \/ Design = "trust" \/ (mine /\ Design # "disown") THEN rows ELSE rows \ carried)
          /\ carried' = (IF sure THEN carried ELSE {})
          /\ UNCHANGED <<plays, sure, said, mine, left>>
Next == Change \/ Player \/ Report \/ Ask \/ Crowd \/ Settle
Spec == Init /\ [][Next]_vars

PlayingKept == (phase = "asked" \/ (phase = "settled" /\ sure)) /\ plays = "a" => "a" \in rows
OldGone == phase # "before" => "b" \notin rows
MovedOn == said = "c" /\ ~mine => "a" \notin rows
Answered == phase = "settled" /\ ~sure /\ ~mine => "a" \notin rows
PauseKeeps == sure /\ said = "paused" => "a" \in rows
AskedKept == mine => "a" \in rows
=============================================================================
