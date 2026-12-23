--------------------------- MODULE MainRequest ---------------------------
CONSTANT Design
VARIABLES phase, failed, request, page, waiting, saved, shown
vars == <<phase, failed, request, page, waiting, saved, shown>>
\* Filtering begins before the page starts. Only the intended main request
\* can cross its start. Child requests still belong to the old document.
Addresses == {"literal", "caseOrDefaultPort", "differentQuery"}
Matches(a) == IF Design = "literal" THEN a = "literal" ELSE a # "differentQuery"
own == request # "differentQuery" /\ page # "differentQuery"
Init == /\ phase = "before" /\ failed \in BOOLEAN /\ request \in Addresses /\ page \in Addresses
        /\ waiting = TRUE /\ saved = FALSE /\ shown = FALSE
Filter == /\ waiting /\ waiting' = FALSE
          /\ saved' = (phase = "before" /\ Matches(request) /\ ~(failed /\ Design = "drop"))
          /\ shown' = IF phase = "before" THEN ~failed
                       ELSE IF phase = "started" THEN Matches(request) /\ Matches(page) /\ Design # "strict"
                       ELSE own /\ Design = "address"
          /\ UNCHANGED <<phase, failed, request, page>>
Start == /\ phase = "before" /\ phase' = "started"
         /\ shown' = (saved /\ Matches(page)) /\ saved' = FALSE
         /\ UNCHANGED <<waiting, failed, request, page>>
\* Another navigation (even to the same address), history reset, failure or Stop.
Retire == /\ phase # "retired" /\ phase' = "retired"
          /\ shown' = FALSE /\ saved' = FALSE
          /\ UNCHANGED <<waiting, failed, request, page>>
Next == Filter \/ Start \/ Retire \/ (phase = "started" /\ ~waiting /\ UNCHANGED vars)
        \/ (phase = "retired" /\ ~waiting /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Filter) /\ WF_vars(Start)
Current == (phase = "started" /\ ~waiting) => shown = own
Isolated == (phase = "retired" => ~shown /\ ~saved) /\ (phase = "before" /\ failed => ~shown)
Settles == <>(~waiting /\ phase # "before")
=============================================================================
