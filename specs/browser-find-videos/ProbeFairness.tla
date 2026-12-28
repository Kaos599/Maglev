--------------------------- MODULE ProbeFairness ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES admitted
vars == <<admitted>>
Requests == {"a1", "a2", "a3", "b1"}
Group(r) == IF r = "b1" THEN "b" ELSE "a"
HostCap == 3
GroupCap == 2
Init == admitted = {}
Count(g) == Cardinality({r \in admitted : Group(r) = g})
Admit(r) == /\ r \in Requests \ admitted
            /\ Cardinality(admitted) < HostCap
            /\ Design = "unfair" \/ Count(Group(r)) < GroupCap
            /\ admitted' = admitted \cup {r}
Next == \E r \in Requests : Admit(r)
Spec == Init /\ [][Next]_vars
Bounded == Cardinality(admitted) <= HostCap
Fair == Count("a") <= GroupCap
=============================================================================
