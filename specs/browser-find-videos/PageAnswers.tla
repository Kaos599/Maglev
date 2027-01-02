--------------------------- MODULE PageAnswers ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES view, doc, bound, alive, asked, done, waiting, sent, list, lost, late
vars == <<view, doc, bound, alive, asked, done, waiting, sent, list, lost, late>>

\* Playlists the scripts of one frame ask for.
Lists == {"a", "b", "c"}
\* How many rows the app's own finding may have. What only the page's scripts told of gets what is left of it.
Cap == 2
Own == {r \in list : r[2] = "app"}
Listed(u) == \E r \in list : r[1] = u

\* view is the page's view and doc the one the app knows. bound is what the frame's script may report for, 0 for none.
\* asked is the view a list was asked for in (0: not yet). done holds those whose text reached Maglev's script, waiting
\* those that came while bound was 0. lost and late only remember that something went wrong.
Init == /\ view = 1 /\ doc = 1 /\ bound = 0 /\ alive = TRUE
        /\ asked = [u \in Lists |-> 0] /\ done = {} /\ waiting = {} /\ sent = {}
        /\ list = {} /\ lost = FALSE /\ late = FALSE

Ask(u) == /\ alive /\ asked[u] = 0 /\ asked' = [asked EXCEPT ![u] = view]
          /\ UNCHANGED <<view, doc, bound, alive, done, waiting, sent, list, lost, late>>

\* After an address change, an answer without a unique request time is left out. The model assumes known identifies
\* the request; in the implementation a missing old timing entry plus a later reuse of its URL can violate that assumption.
\* The page's script reads the answer, and its text is handed over only when its visit is known.
Hand(u, known) ==
    /\ alive /\ asked[u] # 0 /\ u \notin done
    /\ (known \/ view = 1 \/ Design = "blind")
    /\ done' = done \cup {u}
    /\ waiting' = IF bound = 0 /\ Design # "deaf" THEN waiting \cup {u} ELSE waiting
    /\ sent' = IF bound # 0 /\ (asked[u] = view \/ Design = "blind") THEN sent \cup {<<bound, u>>} ELSE sent
    /\ UNCHANGED <<view, doc, bound, alive, asked, list, lost, late>>

\* The page changes its address. Its script knows at once, the app a moment later.
Move == /\ alive /\ view = 1 /\ view' = 2 /\ bound' = 0
        /\ UNCHANGED <<doc, alive, asked, done, waiting, sent, list, lost, late>>
Follow == /\ doc # view /\ doc' = view /\ list' = {}
          /\ UNCHANGED <<view, bound, alive, asked, done, waiting, sent, lost, late>>
Bind == /\ alive /\ bound = 0 /\ doc = view /\ bound' = doc
        /\ sent' = sent \cup {<<doc, u>> : u \in {w \in waiting : asked[w] = view \/ Design = "blind"}}
        /\ waiting' = {}
        /\ UNCHANGED <<view, doc, alive, asked, done, list, lost, late>>

\* The frame goes. What it told before that may still be on its way.
Leave == /\ alive /\ alive' = FALSE /\ bound' = 0 /\ waiting' = {}
         /\ UNCHANGED <<view, doc, asked, done, sent, list, lost, late>>

\* The app finds a list by itself, as it did before. Its oldest row makes room.
Find(u) ==
    /\ asked[u] = doc /\ view = doc /\ <<u, "app">> \notin list
    /\ \E gone \in {{}} \cup {{r} : r \in Own} :
          /\ (gone = {}) = (Cardinality(Own) < Cap)
          /\ list' = {r \in list : r[1] # u /\ r \notin gone} \cup {<<u, "app">>}
    /\ UNCHANGED <<view, doc, bound, alive, asked, done, waiting, sent, lost, late>>

Arrive(m) ==
    LET u == m[2]
        fits == Cardinality(list) < Cap
        takes == /\ m[1] = doc /\ (alive \/ Design = "ghost")
                 /\ ~Listed(u) \/ Design = "twice"
                 /\ fits \/ Design = "push"
    IN /\ m \in sent /\ sent' = sent \ {m}
       /\ \E gone \in {{}} \cup {{r} : r \in Own} :
             /\ (gone # {}) = (takes /\ ~fits /\ Own # {})
             /\ list' = IF takes THEN (list \ gone) \cup {<<u, "page">>} ELSE list
             /\ lost' = (lost \/ gone # {})
       /\ late' = (late \/ (takes /\ ~alive))
       /\ UNCHANGED <<view, doc, bound, alive, asked, done, waiting>>

Next == Move \/ Follow \/ Bind \/ Leave \/ (\E u \in Lists : Ask(u) \/ (\E known \in BOOLEAN : Hand(u, known)) \/ Find(u)) \/ (\E m \in sent : Arrive(m))
Spec == Init /\ [][Next]_vars

\* A row was asked for in the view it is shown for.
Current == \A r \in list : asked[r[1]] = doc
\* Found both ways, a list still has one row.
One == \A r, s \in list : r[1] = s[1] => r = s
\* What the page tells never costs a row the app found itself.
Kept == ~lost
\* A frame that is gone adds nothing.
Gone == ~late
\* What was read in this view is listed once everything arrived, as far as there is room.
Told == (alive /\ bound = view /\ sent = {}) =>
        \A u \in done : asked[u] = view => (Listed(u) \/ Cardinality(list) >= Cap)
===========================================================================
