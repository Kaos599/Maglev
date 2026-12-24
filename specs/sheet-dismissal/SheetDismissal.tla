---- MODULE SheetDismissal ----
EXTENDS Naturals
CONSTANT Design
VARIABLES attempt, phase, pending, stale, canceled
vars == <<attempt, phase, pending, stale, canceled>>
Live == phase \in {"open","timeout"}
Init == /\ attempt = 1 /\ phase = "open" /\ pending = {}
        /\ stale = FALSE /\ canceled = FALSE
Begin == /\ Live /\ attempt \notin pending
         /\ pending' = pending \cup {attempt}
         /\ UNCHANGED <<attempt,phase,stale,canceled>>
Timeout == /\ phase = "open" /\ phase' = "timeout"
           /\ UNCHANGED <<attempt,pending,stale,canceled>>
\* Retry, replacement or reopening. A timeout alone still lets the current attempt finish.
Replace == /\ attempt = 1 /\ attempt' = 2 /\ phase' = "open"
           /\ UNCHANGED <<pending,stale,canceled>>
Dismiss == /\ Live /\ phase' = "closed"
           /\ UNCHANGED <<attempt,pending,stale,canceled>>
CancelPan == /\ Live /\ canceled' = (Design = "cancelCloses")
             /\ phase' = IF canceled' THEN "closed" ELSE phase
             /\ UNCHANGED <<attempt,pending,stale>>
Complete(a) ==
    LET valid == Live /\ a = attempt
        accept == valid \/ (Design = "late" /\ phase = "closed")
                        \/ (Design = "reused" /\ Live)
    IN /\ a \in pending /\ pending' = pending \ {a}
       /\ phase' = IF accept THEN "solved" ELSE phase
       /\ stale' = (stale \/ (accept /\ ~valid))
       /\ UNCHANGED <<attempt,canceled>>
Next == Begin \/ Timeout \/ Replace \/ Dismiss \/ CancelPan \/ (\E a \in 1..2 : Complete(a))
        \/ (~Live /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ (\A a \in 1..2 : WF_vars(Complete(a)))
OnlyCurrent == ~stale
CanceledStaysOpen == ~canceled
Settles == \A a \in 1..2 : (a \in pending) ~> (a \notin pending)
====
