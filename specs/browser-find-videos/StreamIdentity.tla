--------------------------- MODULE StreamIdentity ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES step, keys, rows
vars == <<step, keys, rows>>
Key(x) ==
  CASE x = "reload" /\ Design = "reload" -> "first"
    [] x = "other" /\ Design = "path" -> "first"
    [] OTHER -> x
Group(x) == IF x = "other" THEN "other" ELSE "reloads"
Observation(n) == CASE n = 0 -> "first" [] n = 1 -> "reload"
  [] n = 2 -> "churn" [] n = 3 -> "other" [] OTHER -> "first"
Init == /\ step = 0 /\ keys = {} /\ rows = {}
Next ==
  /\ step < 5
  /\ LET x == Observation(step)
         count == Cardinality({r \in rows : Group(r) = Group(x)})
     IN IF Key(x) \notin keys /\ Cardinality(keys) < 3 /\ (Design = "unfair" \/ count < 2)
        THEN /\ keys' = keys \cup {Key(x)} /\ rows' = rows \cup {x}
        ELSE /\ UNCHANGED <<keys, rows>>
  /\ step' = step + 1
Spec == Init /\ [][Next]_vars
Different == step >= 4 => {"first", "other"} \subseteq rows
Distinct == step >= 2 => {"first", "reload"} \subseteq rows
Fair == Cardinality({r \in rows : Group(r) = "reloads"}) <= 2
Bounded == Cardinality(keys) <= 3
=============================================================================
