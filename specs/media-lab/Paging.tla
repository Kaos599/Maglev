--------------------------- MODULE Paging ---------------------------
EXTENDS Integers

\* A single provider can answer out of order after blur and resume.
VARIABLES issued, active, page, pages, ended
vars == <<issued, active, page, pages, ended>>
Init == /\ issued = 0 /\ active = 0 /\ page = 0 /\ pages = {} /\ ended = FALSE
More == /\ ~ended /\ active = 0 /\ issued < 4
        /\ issued' = issued + 1 /\ active' = issued'
        /\ UNCHANGED <<page, pages, ended>>
Pause == /\ active # 0 /\ active' = 0
         /\ UNCHANGED <<issued, page, pages, ended>>
Reply(id, more) ==
    /\ id \in 1..issued
    /\ IF id = active THEN
            /\ active' = 0 /\ pages' = pages \cup {page}
            /\ page' = page + 1 /\ ended' = (~more \/ page' = 3)
            /\ UNCHANGED issued
       ELSE UNCHANGED vars
Next == More \/ Pause \/ (\E id \in 1..issued, more \in BOOLEAN : Reply(id, more))
Spec == Init /\ [][Next]_vars
Contiguous == pages = (0..(page-1)) /\ page <= 3
NoOverlap == active = 0 \/ (active = issued /\ ~ended)
StaleIgnored == [][(active = 0) => UNCHANGED <<pages, page, ended>>]_vars
=============================================================================
