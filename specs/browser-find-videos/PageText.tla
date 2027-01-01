---------------------------- MODULE PageText ----------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES doc, bound, here, past, read, looks, sent, list
vars == <<doc, bound, here, past, read, looks, sent, list>>

\* Scripts of one page that each hold a playlist written out as text. Each names one address.
Texts == {"a", "b", "c"}
\* How many such rows a page gets.
Cap == 2

\* doc is the page's view as the app has it, bound the one the frame's script last heard of (0 for none yet).
\* here is what the page holds now, past what it held at any moment of this view.
\* looks counts how often each script was read through. sent holds messages on their way.
Init == /\ doc = 1 /\ bound = 0 /\ here = {"a"} /\ past = {"a"} /\ read = {}
        /\ looks = [t \in Texts |-> 0] /\ sent = {} /\ list = {}

Add(t) == /\ t \notin here /\ t \notin read /\ here' = here \cup {t} /\ past' = past \cup {t}
          /\ UNCHANGED <<doc, bound, read, looks, sent, list>>

Remove(t) == /\ t \in here /\ here' = here \ {t}
             /\ UNCHANGED <<doc, bound, past, read, looks, sent, list>>

\* The page is read when it is complete and after scripts are added to it. Nothing goes out before the app answered.
Read(t) == /\ t \in here
           /\ t \notin read \/ (Design = "again" /\ looks[t] < 2)
           /\ read' = read \cup {t} /\ looks' = [looks EXCEPT ![t] = @ + 1]
           /\ sent' = IF bound = 0 THEN sent ELSE sent \cup {<<bound, t>>}
           /\ UNCHANGED <<doc, bound, here, past, list>>

\* The page changes its address without loading again: the app empties the list and tells the frame of the new view.
Move == /\ doc = 1 /\ doc' = 2 /\ list' = {} /\ past' = here
        /\ UNCHANGED <<bound, here, read, looks, sent>>

Bind == /\ bound # doc /\ bound' = doc
        /\ sent' = sent \cup (CASE Design = "forget" /\ bound # 0 -> {}
                                [] Design = "ghost" -> {<<doc, t>> : t \in read}
                                [] OTHER -> {<<doc, t>> : t \in read \cap here})
        /\ UNCHANGED <<doc, here, past, read, looks, list>>

Arrive(m) == /\ m \in sent /\ sent' = sent \ {m}
             /\ list' = IF /\ m[1] = doc \/ Design = "late"
                           /\ m[2] \in list \/ Cardinality(list) < Cap \/ Design = "flood"
                        THEN list \cup {m[2]} ELSE list
             /\ UNCHANGED <<doc, bound, here, past, read, looks>>

Next == Move \/ Bind \/ (\E t \in Texts : Add(t) \/ Remove(t) \/ Read(t)) \/ (\E m \in sent : Arrive(m))
Spec == Init /\ [][Next]_vars

\* A row comes from what the page held in this view.
Current == list \subseteq past
\* A script is read through once, however often the page changes around it.
ReadOnce == \A t \in Texts : looks[t] <= 1
Bounded == Cardinality(list) <= Cap
\* Once everything was told, what the page holds is listed, as far as there is room.
Told == (bound = doc /\ sent = {}) => (read \cap here \subseteq list \/ Cardinality(list) >= Cap)
===========================================================================
