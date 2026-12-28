------------------------ MODULE ListForegroundPolicy ------------------------
EXTENDS Naturals
CONSTANT Broken
Rows == {"sources", "filters"}
VARIABLES cooling, good, phase, allowed, visible, bad
vars == <<cooling, good, phase, allowed, visible, bad>>
Init == /\ cooling = {} /\ good = {} /\ phase = "idle"
        /\ allowed = TRUE /\ visible = TRUE /\ bad = FALSE

\* Each row has its own interval. Manual work can replace a failure at any time.
Try(row, manual, success) ==
    /\ phase = "idle"
    /\ manual \/ (row \notin good /\ (row \notin cooling \/ Broken = "repeat"))
    /\ cooling' = IF success THEN cooling \ {row} ELSE IF manual THEN cooling ELSE cooling \cup {row}
    /\ good' = IF success THEN good \cup {row} ELSE good
    /\ bad' = (~manual /\ row \in cooling)
    /\ UNCHANGED <<phase, allowed, visible>>
Expire(row) == /\ phase = "idle" /\ cooling' = cooling \ {row} /\ good' = good \ {row}
               /\ UNCHANGED <<phase, allowed, visible, bad>>
\* A blocked final read releases the reservation with the old manual error intact.
Skip == /\ phase = "idle" /\ visible' = (Broken # "erase")
        /\ UNCHANGED <<cooling, good, phase, allowed, bad>>
Charge == /\ phase = "idle" /\ good \cup cooling = Rows
          /\ good = Rows \/ Broken = "charge"
          /\ bad' = (good # Rows) /\ UNCHANGED <<cooling, good, phase, allowed, visible>>

\* A delayed native answer, commit lookup and catalog body can each cross cancellation.
Begin == /\ phase = "idle" /\ "filters" \notin good \cup cooling
         /\ phase' = "native" /\ UNCHANGED <<cooling, good, allowed, visible, bad>>
Stop == /\ allowed /\ phase \in {"native", "lookup", "body"} /\ allowed' = FALSE
        /\ UNCHANGED <<cooling, good, phase, visible, bad>>
Reply == /\ phase \in {"native", "lookup", "body"}
         /\ phase' = IF ~allowed /\ Broken # "late" THEN "done"
                      ELSE CASE phase = "native" -> "lookup" [] phase = "lookup" -> "body" [] OTHER -> "done"
         /\ bad' = (~allowed /\ Broken = "late")
         /\ UNCHANGED <<cooling, good, allowed, visible>>
Timeout == /\ phase \in {"lookup", "body"}
           /\ phase' = IF Broken = "hang" THEN phase ELSE "done"
           /\ UNCHANGED <<cooling, good, allowed, visible, bad>>
Next == (\E row \in Rows : Expire(row) \/ (\E m,s \in BOOLEAN : Try(row,m,s)))
        \/ Skip \/ Charge \/ Begin \/ Stop \/ Reply \/ Timeout
Spec == Init /\ [][Next]_vars /\ WF_vars(Timeout)
RespectPolicy == ~bad
KeepManual == visible
BoundedCatalog == (phase \in {"lookup", "body"}) ~> (phase = "done")
=============================================================================
