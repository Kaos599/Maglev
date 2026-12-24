---- MODULE ResumeBodyRetries ----
EXTENDS Naturals
CONSTANT Design
VARIABLES held, peak, retries, stalls, body, refresh, phase
vars == <<held, peak, retries, stalls, body, refresh, phase>>

Init == /\ held = 2 /\ peak = 2 /\ retries = 0 /\ stalls = 0
        /\ body = 0 /\ refresh = FALSE /\ phase = "request"

Answer(n, slow) ==
    LET moved == n > 0
        higher == n > peak
        forgive == IF Design = "report" THEN moved ELSE higher
        used == IF forgive THEN 0 ELSE retries
        quiet == IF forgive THEN 0 ELSE stalls
    IN /\ phase = "request"
       /\ body' = n
       /\ held' = IF moved THEN n ELSE held
       /\ peak' = IF higher THEN n ELSE peak
       /\ refresh' = IF Design = "offset" THEN held' # held ELSE moved
       /\ retries' = IF slow THEN used ELSE used + 1
       /\ stalls' = IF slow THEN quiet + 1 ELSE quiet
       /\ phase' = IF n = 4 THEN "done"
                   ELSE IF retries' > 2 \/ stalls' > 1 THEN "failed" ELSE "request"

Attempt == \E n \in 0..4, slow \in BOOLEAN : Answer(n, slow)
Next == Attempt \/ (phase # "request" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Attempt)
RefreshOnBytes == refresh = (body > 0)
Terminates == <>(phase # "request")
====
