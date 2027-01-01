------------------------------ MODULE Scan ----------------------------------
EXTENDS Naturals, FiniteSets
VARIABLES dirty, pending, full, broad
vars == <<dirty, pending, full, broad>>
Links == {"a","b","c"}
Limit == 2
Init == /\ dirty = {}
        /\ pending = {}
        /\ full = FALSE
        /\ broad = FALSE

\* An ordinary link changed. Once the batch fills, retain no individual nodes.
Link(n) ==
    /\ pending' = pending \cup {n}
    /\ full' = (full \/ Cardinality(dirty \cup {n}) > Limit)
    /\ dirty' = IF full' THEN {} ELSE dirty \cup {n}
    /\ UNCHANGED broad
\* Anything with dependencies beyond one anchor needs the whole document.
Invalidate ==
    /\ broad' = TRUE
    /\ full' = TRUE
    /\ dirty' = {}
    /\ UNCHANGED pending
\* Manual refresh also consumes the queued work before the timer can run.
Flush == /\ dirty' = {}
         /\ pending' = {}
         /\ full' = FALSE
         /\ broad' = FALSE
Next == (\E n \in Links : Link(n)) \/ Invalidate \/ Flush
Spec == Init /\ [][Next]_vars

TypeOK == /\ dirty \subseteq Links /\ pending \subseteq Links
          /\ full \in BOOLEAN /\ broad \in BOOLEAN
          /\ Cardinality(dirty) <= Limit
FullDominates == (broad => full) /\ (full => dirty = {})
AllChangesCovered == full \/ dirty = pending
=============================================================================
