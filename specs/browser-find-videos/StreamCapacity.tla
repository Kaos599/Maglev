--------------------------- MODULE StreamCapacity ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES world, step, shown
vars == <<world, step, shown>>
\* The first two addresses differ only in an opaque query value. They may be
\* one stream with a rotated credential or two different streams. The app sees
\* the same observations in either world. The third has another selected value.
Init == /\ world \in {"rotation", "distinct"}
        /\ step = 0 /\ shown = {}
Next ==
  /\ step < 3
  /\ CASE step = 0 -> shown' = {"a"}
       [] step = 1 -> shown' = shown \cup {"b"}
       [] OTHER -> shown' = IF Design = "evict" THEN (shown \ {"a"}) \cup {"c"} ELSE shown
  /\ step' = step + 1
  /\ UNCHANGED world
Spec == Init /\ [][Next]_vars
Bounded == Cardinality(shown) <= 2
PriorKept == (world = "distinct" /\ step = 3) => "a" \in shown
NewKept == (world = "rotation" /\ step = 3) => "c" \in shown
=============================================================================
