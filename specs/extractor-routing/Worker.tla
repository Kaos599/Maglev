--------------------------- MODULE Worker ---------------------------
EXTENDS Naturals
VARIABLES installed, worker, active, cancelled, result, stopWorks
CONSTANT DESIGN
vars == <<installed, worker, active, cancelled, result, stopWorks>>
Init == /\ installed = 1 /\ worker = 0 /\ active = FALSE
        /\ cancelled = FALSE /\ result = 0 /\ stopWorks \in BOOLEAN
Start == /\ ~active /\ result = 0 /\ worker' = installed /\ active' = TRUE
         /\ cancelled' = FALSE /\ UNCHANGED <<installed,result,stopWorks>>
Cancel == /\ active /\ ~cancelled /\ cancelled' = TRUE
          /\ UNCHANGED <<installed,worker,active,result,stopWorks>>
Answer == /\ active
          /\ result' = IF ~cancelled \/ DESIGN = "late" THEN worker ELSE 0
          /\ active' = FALSE /\ UNCHANGED <<installed,worker,cancelled,stopWorks>>
Swap == /\ ~active /\ (worker = 0 \/ stopWorks \/ DESIGN = "noStop")
        /\ installed' = 3 - installed
        /\ worker' = IF DESIGN = "stale" \/ (DESIGN = "noStop" /\ ~stopWorks) THEN worker ELSE 0
        /\ UNCHANGED <<active,cancelled,result,stopWorks>>
Reuse == /\ ~active /\ result = 0 /\ worker # 0 /\ active' = TRUE
         /\ cancelled' = FALSE /\ UNCHANGED <<installed,worker,result,stopWorks>>
Clear == /\ result # 0 /\ result' = 0 /\ UNCHANGED <<installed,worker,active,cancelled,stopWorks>>
Next == Start \/ Cancel \/ Answer \/ Swap \/ Reuse \/ Clear
Spec == Init /\ [][Next]_vars
CurrentWorker == active => worker = installed
NoLateAnswer == cancelled => result = 0
=============================================================================
