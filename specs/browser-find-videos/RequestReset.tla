--------------------------- MODULE RequestReset ---------------------------
CONSTANT Design
VARIABLES phase, waiting, row, headers
vars == <<phase, waiting, row, headers>>
\* One request started before failure, delayed by filtering. A header-only
\* response can also supply a later playlist, even if there is no tray row.
Init == /\ phase = "open" /\ waiting = TRUE /\ row = FALSE /\ headers = FALSE
Deliver == /\ waiting /\ waiting' = FALSE
           /\ LET accepted == phase # "closed" \/ Design = "late"
              IN /\ headers' = (headers \/ accepted)
                 /\ row' = (row \/ accepted)
           /\ UNCHANGED phase
Invalidate == /\ phase = "open"
              /\ phase' = IF Design = "split" THEN "cleared" ELSE "closed"
              /\ row' = FALSE /\ headers' = IF Design = "keep" THEN headers ELSE FALSE
              /\ UNCHANGED waiting
Finish == /\ phase = "cleared" /\ phase' = "closed"
          /\ UNCHANGED <<waiting, row, headers>>
Next == Deliver \/ Invalidate \/ Finish \/ (phase = "closed" /\ ~waiting /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Invalidate) /\ WF_vars(Deliver) /\ WF_vars(Finish)
Isolated == phase = "closed" => ~row /\ ~headers
Settled == <>(phase = "closed" /\ ~waiting)
=============================================================================
