----------------------- MODULE CopyOwner -----------------------
EXTENDS Naturals
CONSTANT Design
Unbound == 3
VARIABLES row, phase, marker, credit, proof, restarted
vars == <<row, phase, marker, credit, proof, restarted>>
\* Generation 1 is the only verified copy. Generation 2 reuses its ID and destination.
Init == /\ row = 1 /\ phase = "snapshot" /\ marker = 0 /\ credit = 0
        /\ proof = "none" /\ restarted = FALSE
Start == /\ phase = "snapshot"
         /\ phase' = IF row = 1 THEN "copy" ELSE IF Design = "oldPoll" THEN "stale" ELSE "done"
         /\ UNCHANGED <<row,marker,credit,proof,restarted>>
Verify == /\ phase \in {"copy","stale"} /\ phase' = IF phase = "copy" THEN "ready" ELSE "wrong"
          /\ UNCHANGED <<row,marker,credit,proof,restarted>>
Publish == /\ phase \in {"ready","wrong"} /\ phase' = "done"
           /\ IF row = 1 \/ Design = "late" \/ phase = "wrong"
              THEN \/ /\ marker' = 1 /\ proof' \in {"disk","memory"}
                   \/ /\ marker' = Unbound /\ proof' = "none"
              ELSE UNCHANGED <<marker,proof>>
           /\ UNCHANGED <<row,credit,restarted>>
\* Rust can persist removal before Android retires the callback and marker.
Remove == /\ row = 1 /\ row' = 0
          /\ marker' = IF phase = "done" /\ ~restarted THEN marker ELSE 0
          /\ UNCHANGED <<phase,credit,proof,restarted>>
Clear == /\ row = 0 /\ marker # 0 /\ marker' = 0
         /\ UNCHANGED <<row,phase,credit,proof,restarted>>
\* Native removal and Clear share the local admission monitor. The bypass
\* configuration exercises ownership independently of that monitor.
ReAdd == /\ row = 0 /\ row' = 2
         /\ (marker = 0 \/ restarted \/ Design \in {"late","bypass","bindFirst"})
         /\ UNCHANGED <<phase,marker,credit,proof,restarted>>
Restart == /\ phase = "done" /\ ~restarted /\ restarted' = TRUE
           /\ proof' = IF proof = "memory" THEN "none" ELSE proof
           /\ UNCHANGED <<row,phase,marker,credit>>
Usable == marker # 0 /\ row # 0 /\
          (marker = row \/ Design \in {"late","oldPoll","idOnly"} \/
           (Design = "bindFirst" /\ marker = Unbound /\ ~restarted))
Replay == /\ credit = 0
          /\ IF Usable THEN credit' = row
             ELSE IF proof # "none" THEN credit' = 1 ELSE UNCHANGED credit
          /\ UNCHANGED <<row,phase,marker,proof,restarted>>
Next == Start \/ Verify \/ Publish \/ Remove \/ Clear \/ ReAdd \/ Restart \/ Replay \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(Verify) /\ WF_vars(Publish)
Current == Usable => row = marker
RetiredBeforeReuse == (row = 2 /\ ~restarted) => marker = 0
NoBorrow == credit # 2
Settles == <>(phase = "done")
================================================================
