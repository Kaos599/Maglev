--------------------------- MODULE InitialLink ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES initial, event, visible
vars == <<initial, event, visible>>
Init == /\ initial = TRUE /\ event = "pending" /\ visible = "unknown"
\* The initial query saw A. The first callback reports B or loss.
Publish == /\ initial /\ initial' = FALSE
           /\ visible' = IF event = "pending" \/ Design = "overwrite" THEN "A" ELSE visible
           /\ UNCHANGED event
Notify == /\ event = "pending" /\ event' \in {"B","lost"}
          /\ visible' = event' /\ UNCHANGED initial
Done == ~initial /\ event # "pending"
Next == Publish \/ Notify \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Newest == event # "pending" => visible = event
Settles == <>Done
=========================================================================
