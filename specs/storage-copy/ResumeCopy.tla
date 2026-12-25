---- MODULE ResumeCopy ----
EXTENDS Naturals
CONSTANT Design
VARIABLES wanted, receipt, worker, service, pending, noticed, sidecar, verifying, debt
vars == <<wanted, receipt, worker, service, pending, noticed, sidecar, verifying, debt>>
Init == /\ wanted = 1 /\ receipt = 0 /\ worker = 0 /\ service = TRUE /\ pending = TRUE
        /\ noticed = 0 /\ sidecar = FALSE /\ verifying = TRUE /\ debt = IF Design = "forget" THEN 0 ELSE 8
Finish == /\ verifying /\ verifying' = FALSE /\ debt' = 8
          /\ UNCHANGED <<wanted,receipt,worker,service,pending,noticed,sidecar>>
Claim == /\ ~verifying /\ service /\ worker = 0 /\ receipt < wanted
         /\ worker' = wanted
         /\ UNCHANGED <<wanted,receipt,service,pending,noticed,sidecar,verifying,debt>>
Expand == /\ wanted = 1 /\ wanted' = 2 /\ pending' = TRUE /\ service' = TRUE
          /\ receipt' = IF Design = "reuse" /\ receipt = 1 THEN 2 ELSE receipt
          /\ UNCHANGED <<worker,noticed,sidecar,verifying,debt>>
Commit == /\ worker > 0 /\ worker' = 0
          /\ receipt' = IF Design = "late" THEN wanted ELSE worker
          /\ UNCHANGED <<wanted,service,pending,noticed,sidecar,verifying,debt>>
Kill == /\ worker' = 0 /\ service' = (Design # "idle")
        /\ pending' = (pending /\ Design # "lost")
        /\ UNCHANGED <<wanted,receipt,noticed,sidecar,verifying,debt>>
Notify == /\ pending /\ receipt = wanted /\ pending' = FALSE /\ noticed' = receipt
          /\ UNCHANGED <<wanted,receipt,worker,service,sidecar,verifying,debt>>
Place == /\ (receipt > 0 \/ Design = "private") /\ sidecar' = TRUE
         /\ UNCHANGED <<wanted,receipt,worker,service,pending,noticed,verifying,debt>>
Next == Finish \/ Claim \/ Expand \/ Commit \/ Kill \/ Notify \/ Place
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish) /\ WF_vars(Claim) /\ SF_vars(Commit) /\ WF_vars(Notify)
Honest == [][receipt' = receipt \/ (worker > 0 /\ receipt' = worker /\ receipt' > receipt)]_vars
Live == receipt < wanted => service
Beside == sidecar => receipt > 0
Reserved == verifying => debt = 8
Reported == <>[](noticed = wanted)
====
