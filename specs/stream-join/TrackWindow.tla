-------------------------- MODULE TrackWindow --------------------------
EXTENDS Naturals, FiniteSets, Sequences
\* A single ordered window over the remaining segments of both tracks.
\* Audio finishes first. A retry can lose a request but never a committed segment.
VARIABLE paired
Plan == IF paired THEN <<"video", "audio", "video", "audio", "video">>
        ELSE <<"video", "video", "video", "audio", "audio">>
Cap == 3
VARIABLES open, ready, written, slots
vars == <<open, ready, written, slots, paired>>
Front == Cardinality(written) + 1
NextFree == Front + Cardinality(open) + Cardinality(ready)
Init == /\ paired \in BOOLEAN /\ open = {} /\ ready = {} /\ written = {} /\ slots = Cap
Ask == /\ (paired \/ NextFree # 4 \/ Front = 4)
       /\ NextFree <= Len(Plan) /\ Cardinality(open) < slots
       /\ open' = open \cup {NextFree} /\ UNCHANGED <<ready,written,slots>>
Receive == \E i \in open :
    /\ open' = open \ {i} /\ ready' = ready \cup {i}
    /\ UNCHANGED <<written,slots>>
Write == /\ Front \in ready /\ ready' = ready \ {Front}
         /\ written' = written \cup {Front} /\ UNCHANGED <<open,slots>>
Retry == /\ open # {} /\ open' = {} /\ ready' = {}
         /\ slots' = 1 /\ UNCHANGED written
Recover == /\ slots < Cap /\ slots' = slots + 1
           /\ UNCHANGED <<open,ready,written>>
Spec == Init /\ [][(Ask \/ Receive \/ Write \/ Retry \/ Recover) /\ UNCHANGED paired]_vars
SeparateOrigins == ~paired /\ Front <= 3 => NextFree <= 4
Ordered == /\ written = 1..(Front - 1)
           /\ (open \cup ready) = Front..(NextFree - 1)
           /\ open \cap ready = {}
           /\ NextFree <= Len(Plan) + 1
Bounded == Cardinality(open) <= slots /\ slots \in 1..Cap
BothComplete == Front > Len(Plan) =>
    /\ Cardinality({i \in written : Plan[i] = "video"}) = 3
    /\ Cardinality({i \in written : Plan[i] = "audio"}) = 2
=============================================================================
