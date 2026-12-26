---- MODULE RequestIdentity ----
EXTENDS Naturals, FiniteSets
CONSTANT Design
Requests == {"signed-a", "signed-b", "signed-c", "quality-b"}
Limit == 3
GroupLimit == 2
Group(r) == IF r = "quality-b" THEN "other" ELSE "signed"
VARIABLES page, seen, items, fetched
vars == <<page, seen, items, fetched>>
Init == /\ page = 1 /\ seen = {} /\ items = {} /\ fetched = {}
Key(r) == IF Design = "merge" /\ r = "signed-b" THEN "signed-a" ELSE r
Url(r) == IF Design = "rewrite" THEN "stripped" ELSE r
Observe(r) ==
    /\ r \in Requests \ seen /\ Cardinality(seen) < Limit
    /\ (Design = "unfair" \/ Cardinality({s \in seen : Group(s) = Group(r)}) < GroupLimit)
    /\ seen' = seen \cup {r}
    /\ items' = items \cup {[owner |-> page, key |-> Key(r), url |-> Url(r)]}
    /\ UNCHANGED <<page, fetched>>
Fetch(i) == /\ i \in items
    /\ fetched' = fetched \cup {[owner |-> i.owner, url |-> i.url]}
    /\ UNCHANGED <<page, seen, items>>
Navigate == /\ page = 1 /\ page' = 2 /\ seen' = {}
    /\ items' = (IF Design = "leak" THEN items ELSE {})
    /\ fetched' = {}
Next == (\E r \in Requests: Observe(r)) \/ (\E i \in items: Fetch(i)) \/ Navigate
Spec == Init /\ [][Next]_vars
Bounded == Cardinality(items) <= Limit
Fair == Cardinality({s \in seen : Group(s) = "signed"}) <= GroupLimit
Distinct == Cardinality({i.key : i \in items}) = Cardinality(seen)
Original == \A i \in items: i.key = i.url
CurrentPage == \A i \in items: i.owner = page
====
