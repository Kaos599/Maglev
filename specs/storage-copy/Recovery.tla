---------------- MODULE Recovery ----------------
CONSTANT Design
\* left: scratch files of earlier tries still on disk.
VARIABLES source, recorded, file, phase, left
vars == <<source,recorded,file,phase,left>>
Init == /\ source = TRUE /\ recorded = FALSE /\ file = "empty" /\ phase = "start" /\ left = FALSE
\* The scratch file's name is saved with the reserved one, so the next start or the next try can delete it.
Settle == /\ phase = "start" /\ left /\ Design # "leftScratch" /\ left' = FALSE
          /\ UNCHANGED <<source,recorded,file,phase>>
Record == /\ phase = "start" /\ phase' = "ready" /\ (~left \/ Design = "leftScratch")
          /\ recorded' = (Design # "late") /\ UNCHANGED <<source,file,left>>
Write == /\ phase = "ready" /\ phase' = "writing" /\ file' = "partial"
         /\ UNCHANGED <<source,recorded,left>>
Publish == /\ phase \in {"ready","writing"} /\ phase' = "published"
           /\ file' = "complete" /\ source' = (phase = "writing") /\ UNCHANGED <<recorded,left>>
Clean == /\ phase = "published" /\ phase' = "done" /\ source' \in BOOLEAN
         /\ (source' => source) /\ UNCHANGED <<file,recorded,left>>
\* A failed commit, cancellation or process loss during a write keeps the original. Only a process loss leaves the scratch file.
Interrupt == /\ phase \in {"start","ready","writing","published"}
             /\ phase' = IF file = "complete" THEN "done" ELSE "start"
             /\ left' \in {left, left \/ phase = "writing"}
             /\ UNCHANGED <<source,recorded,file>>
Next == Settle \/ Record \/ Write \/ Publish \/ Clean \/ Interrupt \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Settle) /\ SF_vars(Record) /\ SF_vars(Publish) /\ WF_vars(Clean)
Located == source \/ (recorded /\ file = "complete")
Visible == IF recorded /\ (file = "complete" \/ Design = "partial") THEN file ELSE "source"
Whole == Visible \in {"complete","source"}
Recovered == <>(phase = "done" /\ Visible = "complete")
NoneLeft == phase = "done" => ~left
====
