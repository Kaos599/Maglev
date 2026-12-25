------------------------- MODULE StreamRescan -------------------------
CONSTANT Design
VARIABLES isolated, requested, live, phase, pending, shown
vars == <<isolated, requested, live, phase, pending, shown>>
\* One iframe playlist, one unrelated parent video. No further network requests.
\* A row stands while its request is held or a live frame declares it.
Init == /\ isolated \in BOOLEAN /\ requested \in BOOLEAN /\ live \in BOOLEAN
        /\ phase = "open" /\ pending = FALSE
        /\ shown = (requested \/ (isolated /\ live))
ScanAgain == /\ phase \in {"open","flushed"}
             /\ phase' = "scan"
             /\ shown' = (Design # "forget" /\ shown)
             /\ pending' = IF Design = "forget" THEN FALSE
                           ELSE IF Design = "all" THEN requested \/ isolated ELSE shown
             /\ UNCHANGED <<isolated,requested,live>>
ScanDom == /\ phase = "scan" /\ phase' = "ready"
           /\ pending' = (pending \/ (isolated /\ live))
           /\ UNCHANGED <<isolated,requested,live,shown>>
Flush == /\ phase = "ready" /\ phase' = "flushed"
         /\ shown' = (shown \/ pending) /\ pending' = FALSE
         /\ UNCHANGED <<isolated,requested,live>>
Leave == /\ phase # "left" /\ phase' = "left" /\ shown' = FALSE
         /\ pending' = (Design = "leak" /\ pending)
         /\ UNCHANGED <<isolated,requested,live>>
Next == ScanAgain \/ ScanDom \/ Flush \/ Leave \/ (phase = "left" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(ScanDom) /\ WF_vars(Flush)
Exact == phase = "flushed" => shown = (requested \/ (isolated /\ live))
Isolated == phase = "left" => ~pending /\ ~shown
Settles == (phase = "scan") ~> (phase \in {"flushed","left"})
====
