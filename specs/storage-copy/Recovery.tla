---------------- MODULE Recovery ----------------
CONSTANT Design
\* left: files of earlier tries still on disk whose names are saved. stray: one whose name is saved nowhere.
VARIABLES source, recorded, file, phase, left, stray
vars == <<source,recorded,file,phase,left,stray>>
Init == /\ source = TRUE /\ recorded = FALSE /\ file = "none" /\ phase = "start" /\ left = FALSE /\ stray = FALSE
\* The scratch file's name is saved with the reserved one, so the next start or the next try can delete both.
Settle == /\ phase = "start" /\ left /\ Design # "leftScratch" /\ left' = FALSE
          /\ UNCHANGED <<source,recorded,file,phase,stray>>
Record == /\ phase = (IF Design = "reservesFirst" THEN "reserved" ELSE "start") /\ (~left \/ Design = "leftScratch")
          /\ phase' = (IF Design = "reservesFirst" THEN "ready" ELSE "named")
          /\ recorded' = (Design # "late") /\ UNCHANGED <<source,file,left,stray>>
\* The empty file that holds the name.
Reserve == /\ phase = (IF Design = "reservesFirst" THEN "start" ELSE "named") /\ file' = "empty"
           /\ phase' = (IF Design = "reservesFirst" THEN "reserved" ELSE "ready")
           /\ UNCHANGED <<source,recorded,left,stray>>
Write == /\ phase = "ready" /\ phase' = "writing" /\ file' = "partial"
         /\ UNCHANGED <<source,recorded,left,stray>>
Publish == /\ phase \in {"ready","writing"} /\ phase' = "published"
           /\ file' = "complete" /\ source' = (phase = "writing") /\ UNCHANGED <<recorded,left,stray>>
Clean == /\ phase = "published" /\ phase' = "done" /\ source' \in BOOLEAN
         /\ (source' => source) /\ UNCHANGED <<file,recorded,left,stray>>
\* A failed commit, cancellation or process loss during a write keeps the original. Only a process loss leaves files.
Interrupt == /\ phase \in {"start","named","reserved","ready","writing","published"}
             /\ phase' = IF file = "complete" THEN "done" ELSE "start"
             /\ left' \in {left, left \/ phase \in {"ready","writing"}}
             /\ stray' \in {stray, stray \/ phase = "reserved"}
             /\ UNCHANGED <<source,recorded,file>>
Next == Settle \/ Record \/ Reserve \/ Write \/ Publish \/ Clean \/ Interrupt \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Settle) /\ SF_vars(Record) /\ SF_vars(Reserve) /\ SF_vars(Publish) /\ WF_vars(Clean)
Located == source \/ (recorded /\ file = "complete")
Visible == IF recorded /\ (file = "complete" \/ Design = "partial") THEN file ELSE "source"
Whole == Visible \in {"complete","source"}
Recovered == <>(phase = "done" /\ Visible = "complete")
NoneLeft == phase = "done" => ~left
NoStray == ~stray
====
