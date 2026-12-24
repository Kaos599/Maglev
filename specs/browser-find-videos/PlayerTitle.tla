---- MODULE PlayerTitle ----
EXTENDS Naturals
CONSTANT Design

\* Model one tab and document by symmetry. Item IDs are already normalized:
\* range and bytes collapse to the same ID. Other query identities stay distinct.
Items == {1, 2}
Titles == {"first", "second"}
\* "generic" represents any unusable hint. "none" is a hit without a hint.
Reports == Titles \cup {"generic", "none"}
Origins == {"current", "otherTab", "otherDocument"}
Empty == [i \in Items |-> "none"]
VARIABLES seen, firstUsable, hint, selected, edited, shown, frozen
vars == <<seen, firstUsable, hint, selected, edited, shown, frozen>>

Init == /\ seen = {} /\ firstUsable = Empty /\ hint = Empty
        /\ selected = 0 /\ edited = FALSE /\ shown = "closed"
        /\ frozen = "off"

Default(t) == IF t \in Titles THEN t ELSE "page"

\* A combined batch removes the old row before admitting the new hit.
\* Capture the open sheet's text once, even if the same ID returns immediately.
\* firstUsable records the expected result independently of the implementation.
Batch(origin, i, t, remove) ==
    LET local == origin = "current"
        hit == local /\ t # "absent"
        oldSeen == IF remove THEN seen \ {i} ELSE seen
        oldFirst == IF remove THEN [firstUsable EXCEPT ![i] = "none"] ELSE firstUsable
        oldHint == IF remove THEN [hint EXCEPT ![i] = "none"] ELSE hint
        snapshot == IF remove /\ selected = i /\ frozen = "off" THEN shown ELSE frozen
        usable == t \in Titles
        accept == /\ (usable \/ (Design = "generic" /\ t = "generic"))
                  /\ (oldHint[i] = "none" \/ Design = "replace")
                  /\ ~(Design = "drop" /\ i \in oldSeen)
        nextHint == IF ~accept THEN oldHint
                    ELSE IF Design = "cross" THEN [j \in Items |-> t]
                    ELSE [oldHint EXCEPT ![i] = t]
        \* The sheet and the document's rows independently check ownership.
        refresh == /\ (local \/ Design = origin)
                   /\ selected # 0 /\ (selected = i \/ Design = "otherItem")
                   /\ (snapshot = "off" \/ Design = "retain")
                   /\ nextHint[i] # oldHint[i] /\ Design # "snapshot"
                   /\ (~edited \/ Design = "overwrite")
    IN  /\ seen' = IF hit THEN oldSeen \cup {i} ELSE oldSeen
        /\ firstUsable' = IF hit /\ usable /\ oldFirst[i] = "none"
                          THEN [oldFirst EXCEPT ![i] = t] ELSE oldFirst
        /\ hint' = IF hit THEN nextHint ELSE oldHint
        /\ frozen' = snapshot
        /\ shown' = IF refresh THEN Default(nextHint[i]) ELSE shown
        /\ UNCHANGED <<selected, edited>>

Open(i) == /\ selected = 0 /\ i \in seen
           /\ selected' = i /\ shown' = Default(hint[i])
           /\ UNCHANGED <<seen, firstUsable, hint, edited, frozen>>

Edit == /\ selected # 0 /\ ~edited
        /\ edited' = TRUE /\ shown' = "mine"
        /\ frozen' = IF frozen = "off" THEN "off" ELSE "mine"
        /\ UNCHANGED <<seen, firstUsable, hint, selected>>

Close == /\ selected # 0
         /\ selected' = 0 /\ edited' = FALSE /\ shown' = "closed"
         /\ frozen' = "off"
         /\ UNCHANGED <<seen, firstUsable, hint>>

\* Another document replaces the page. A sheet that is open keeps its stream and the text it showed.
Reset == /\ seen' = {} /\ firstUsable' = Empty /\ hint' = Empty
         /\ frozen' = IF selected # 0 /\ frozen = "off" THEN shown ELSE frozen
         /\ shown' = IF Design = "departed" /\ selected # 0 /\ ~edited
                     THEN "newPage" ELSE shown
         /\ UNCHANGED <<selected, edited>>

Next == \/ \E origin \in Origins, i \in Items, t \in Reports : Batch(origin, i, t, FALSE)
        \/ \E i \in seen, t \in (Reports \cup {"absent"}) : Batch("current", i, t, TRUE)
        \/ \E i \in Items : Open(i)
        \/ Edit \/ Close \/ Reset

Spec == Init /\ [][Next]_vars
Exact == hint = firstUsable
KeepEdit == edited => shown = "mine"
SheetMatches == IF selected = 0 THEN shown = "closed"
                ELSE IF frozen # "off" THEN shown = frozen
                ELSE edited \/ shown = Default(firstUsable[selected])
====
