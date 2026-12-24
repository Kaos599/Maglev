------------------- MODULE LegacyDeclarationBudget -------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design

\* Three distinct child proxies compete for two document slots. Each
\* proxy may declare one of two normalized URLs. A slot is a proxy/URL pair.
Frames == 1..3
Urls == 1..2
FrameLimit == 1
DocumentLimit == 2
VARIABLES frame, charged, admitted, live
vars == <<frame, charged, admitted, live>>
ForFrame(s, f) == {p \in s : p[1] = f}

Init == /\ frame = 1 /\ charged = {} /\ admitted = {} /\ live = {}

Declare(u) ==
    LET pair == <<frame, u>>
        room == /\ (Cardinality(charged) < DocumentLimit \/ Design = "unlimited")
                /\ (Cardinality(ForFrame(charged, frame)) < FrameLimit \/ Design = "perFrame")
    IN  /\ pair \notin live
        /\ ((pair \in charged /\ Design # "forget") \/ (pair \notin charged /\ room))
        /\ charged' = charged \cup {pair}
        /\ admitted' = admitted \cup {pair}
        /\ live' = live \cup {pair}
        /\ UNCHANGED frame

\* Scan again or withdraw all live slots. A replacement gets a new proxy
\* but cannot return the departed frame's reservations to the document.
Clear(replace) ==
    /\ IF replace THEN frame < 3 ELSE live # {}
    /\ frame' = IF replace THEN frame + 1 ELSE frame
    /\ live' = {}
    /\ charged' = IF (replace /\ Design = "recycle") \/ (~replace /\ Design = "refund")
                  THEN charged \ ForFrame(charged, frame) ELSE charged
    /\ UNCHANGED admitted

Next == \/ \E u \in Urls : Declare(u)
        \/ Clear(FALSE) \/ Clear(TRUE)
        \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

PerFrame == \A f \in Frames : Cardinality(ForFrame(admitted, f)) <= FrameLimit
PerDocument == Cardinality(admitted) <= DocumentLimit
Persistent == charged = admitted
Reusable == \A p \in ForFrame(admitted, frame) : p \in live \/ ENABLED Declare(p[2])
======================================================================
