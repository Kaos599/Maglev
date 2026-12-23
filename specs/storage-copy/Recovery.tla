---------------- MODULE Recovery ----------------
CONSTANT Design
VARIABLES source, recorded, file, phase
vars == <<source,recorded,file,phase>>
Init == /\ source = TRUE /\ recorded = FALSE /\ file = "empty" /\ phase = "start"
Record == /\ phase = "start" /\ phase' = "ready"
          /\ recorded' = (Design # "late") /\ UNCHANGED <<source,file>>
Write == /\ phase = "ready" /\ phase' = "writing" /\ file' = "partial"
         /\ UNCHANGED <<source,recorded>>
Publish == /\ phase \in {"ready","writing"} /\ phase' = "published"
           /\ file' = "complete" /\ source' = (phase = "writing") /\ UNCHANGED recorded
Clean == /\ phase = "published" /\ phase' = "done" /\ source' \in BOOLEAN
         /\ (source' => source) /\ UNCHANGED <<file,recorded>>
\* A failed commit, cancellation or process loss during a write keeps the original.
Interrupt == /\ phase \in {"start","ready","writing","published"}
             /\ phase' = IF file = "complete" THEN "done" ELSE "start"
             /\ UNCHANGED <<source,recorded,file>>
Next == Record \/ Write \/ Publish \/ Clean \/ Interrupt \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ SF_vars(Record) /\ SF_vars(Publish) /\ WF_vars(Clean)
Located == source \/ (recorded /\ file = "complete")
Visible == IF recorded /\ (file = "complete" \/ Design = "partial") THEN file ELSE "source"
Whole == Visible \in {"complete","source"}
Recovered == <>(phase = "done" /\ Visible = "complete")
====
