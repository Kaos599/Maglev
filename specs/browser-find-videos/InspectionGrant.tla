------------------------- MODULE InspectionGrant -------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES tab, opted, doc, frames, issued, early, replies, active,
          candidate, headers, bodies, checks, spent
policy == <<tab, opted, doc>>
native == <<frames, issued>>
binding == <<early, replies, active>>
counts == <<headers, bodies, checks, spent>>
work == <<candidate, counts>>
vars == <<policy, native, binding, work>>

\* Three distinct proxies compete for two grants. Frame 1 also models the
\* script queue and can survive a same-document navigation into generation 2.
Frames == 1..3
GrantLimit == 2
CheckLimit == 2
RequestLimit == 4
Bound(f) == frames[f] \in {"bound", "blob"}
Live == {f \in issued : Bound(f)}
Allowed == tab = "ordinary" /\ opted
Fresh == [f \in Frames |-> "first"]

Init == /\ tab \in {"ordinary", "private", "signIn"} /\ opted = FALSE /\ doc = 1
        /\ frames = Fresh /\ issued = {}
        /\ early = FALSE /\ replies = {} /\ active = 0
        /\ candidate = FALSE /\ headers = 0 /\ bodies = 0 /\ checks = 0 /\ spent = 0

OptIn == /\ opted = FALSE /\ (tab = "ordinary" \/ Design = tab)
         /\ opted' = TRUE
         /\ UNCHANGED <<tab, doc, native, binding, work>>

\* A signal without a binding is local only. It never registers a frame.
Early == /\ early = FALSE /\ (frames[1] = "first" \/
                         (frames[1] = "again" /\ Design = "relatch"))
         /\ early' = TRUE
         /\ UNCHANGED <<policy, native, replies, active, work>>

Bind(f) == /\ frames[f] \in {"first", "again"}
           /\ frames' = [frames EXCEPT ![f] = IF f = 1 /\ early /\ Design # "drop"
                                               THEN "blob" ELSE "bound"]
           /\ early' = IF f = 1 THEN FALSE ELSE early
           /\ UNCHANGED <<policy, issued, replies, active, work>>

Video(f) == /\ frames[f] = "bound"
            /\ frames' = [frames EXCEPT ![f] = "blob"]
            /\ UNCHANGED <<policy, issued, binding, work>>

Grant(f) ==
    /\ opted \/ Design = "automatic"
    /\ frames[f] = "blob" \/ (Design = "noBlob" /\ Bound(f))
       \/ (Design = "unregistered" /\ frames[f] = "first")
    /\ f \notin issued
    /\ Cardinality(IF Design = "recycle" THEN Live ELSE issued) < GrantLimit
    /\ issued' = issued \cup {f}
    /\ replies' = IF f = 1 THEN replies \cup {doc} ELSE replies
    /\ UNCHANGED <<policy, frames, early, active, work>>

\* The frame can receive a duplicate or an old approval after a new blob.
Accept(g) == /\ g \in replies /\ frames[1] = "blob"
             /\ ((g = doc /\ 1 \in Live) \/ Design = "stale")
             /\ active' = g
             /\ UNCHANGED <<policy, native, early, replies, work>>

Detach(f) ==
    /\ Bound(f)
    /\ frames' = [frames EXCEPT ![f] = "gone"]
    /\ active' = IF f = 1 THEN 0 ELSE active
    /\ candidate' = IF f = 1 THEN FALSE ELSE candidate
    /\ UNCHANGED <<policy, issued, early, replies, counts>>

\* Clear live state and document quota together. Old replies remain in the
\* transport. A surviving script keeps its cumulative request count.
Navigate ==
    /\ doc = 1 /\ doc' = 2
    /\ frames' = [f \in Frames |-> IF frames[f] = "first" THEN "first" ELSE "again"]
    /\ issued' = IF Design = "retain" THEN issued ELSE {}
    /\ early' = FALSE /\ active' = 0 /\ candidate' = FALSE /\ checks' = 0
    /\ UNCHANGED <<tab, opted, replies, headers, bodies, spent>>

Observe == /\ Bound(1) /\ candidate = FALSE /\ spent < RequestLimit
           /\ candidate' = TRUE
           /\ spent' = IF Design = "reserve" THEN spent + 1 ELSE spent
           /\ UNCHANGED <<policy, native, binding, headers, bodies, checks>>

\* A duplicate, an explicit MIME hit or failed admission never reaches the queue.
Discard == /\ candidate /\ candidate' = FALSE
           /\ UNCHANGED <<policy, native, binding, counts>>

Header == /\ Bound(1) /\ spent < (IF Design = "withhold" THEN RequestLimit - CheckLimit ELSE RequestLimit)
          /\ headers' = headers + 1 /\ spent' = spent + 1
          /\ UNCHANGED <<policy, native, binding, candidate, bodies, checks>>

Enqueue == /\ candidate /\ active # 0
           /\ checks < CheckLimit \/ Design = "unlimited"
           /\ spent < RequestLimit \/ Design = "separate"
           /\ candidate' = FALSE /\ checks' = checks + 1
           /\ bodies' = bodies + 1 /\ spent' = spent + 1
           /\ UNCHANGED <<policy, native, binding, headers>>

Next == OptIn \/ Early \/ Navigate \/ Observe \/ Discard \/ Header \/ Enqueue
        \/ (\E f \in Frames : Bind(f) \/ Video(f) \/ Grant(f) \/ Detach(f))
        \/ (\E g \in 1..2 : Accept(g))
        \/ ((\A f \in Frames : frames[f] = "gone") /\ doc = 2 /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars
Consent == opted => tab = "ordinary"
OptInOnly == issued # {} => Allowed
RegisteredBlob == \A f \in issued : frames[f] \in {"blob", "gone"}
Distinct == Cardinality(issued) <= GrantLimit
Current == active # 0 => active = doc /\ 1 \in Live /\ frames[1] = "blob" /\ Allowed
FirstOnly == early => frames[1] = "first"
ReplayFirst == [][(early /\ Bind(1)) => frames'[1] = "blob"]_vars
Released == [][Navigate => issued' = {} /\ active' = 0 /\ early' = FALSE /\ candidate' = FALSE]_vars
PerGrant == checks <= CheckLimit
Shared == headers + bodies <= RequestLimit
ExactCharge == spent = headers + bodies
LegacyRoom == Bound(1) /\ bodies = 0 /\ headers < RequestLimit => ENABLED Header
Useful == /\ \A f \in Frames : (Allowed /\ frames[f] = "blob" /\ f \notin issued
                                /\ Cardinality(issued) < GrantLimit) => ENABLED Grant(f)
          /\ (1 \in Live => ENABLED Accept(doc))
          /\ (candidate /\ active = doc /\ checks < CheckLimit /\ spent < RequestLimit)
             => ENABLED Enqueue
=========================================================================
