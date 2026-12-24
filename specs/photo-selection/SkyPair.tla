--------------------------- MODULE SkyPair ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES records, full, thumb, reachable, picked, preview, phase
vars == <<records, full, thumb, reachable, picked, preview, phase>>
Ids == {"A","B","missing"}
Init == /\ records \in [ {1,2} -> Ids ]
        /\ full \in Ids /\ thumb \in Ids /\ reachable \in BOOLEAN
        /\ picked = "missing" /\ preview = "missing" /\ phase = "read"
\* A and B denote author + CID pairs. Inspect the first rendered image;
\* the other record slot can hold the original after a reorder.
Match == full # "missing" /\ full \in {records[1], records[2]}
Resolve == /\ phase = "read" /\ phase' = "resolved"
           /\ picked' = IF Design = "slot" /\ reachable /\ records[1] # "missing"
                         THEN records[1] ELSE full
           /\ UNCHANGED <<records,full,thumb,reachable,preview>>
Show == /\ phase = "resolved" /\ phase' = "done"
        /\ preview' = IF Design = "any" \/ (thumb = picked /\ Match) THEN thumb ELSE "missing"
        /\ UNCHANGED <<records,full,thumb,reachable,picked>>
Next == Resolve \/ Show \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Original == phase # "read" => picked = full
Paired == phase = "done" => preview = (IF Match /\ thumb = full THEN full ELSE "missing")
Settles == <>(phase = "done")
======================================================================
