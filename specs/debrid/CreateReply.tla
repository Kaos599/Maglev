--------------------------- MODULE CreateReply ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES reply, current, phase, sent, requests, receipt, deadline, waited
vars == <<reply,current,phase,sent,requests,receipt,deadline,waited>>
\* A persisted Premiumize create with no receipt yet. Only a current
\* explicit refusal proves there is no copy. A lost write keeps sent.
Init == /\ reply \in {"busy","timeout","broken","unknown","contradictory","http","lostWrite"}
        /\ current \in BOOLEAN /\ phase = "pending"
        /\ sent = TRUE /\ requests = 1 /\ receipt \in {0,8,12} /\ deadline = 0 /\ waited = FALSE
Clear == (current \/ Design = "late") /\ (reply = "busy" \/ Design = "guess") /\ Design # "sticky"
Answer == /\ phase = "pending" /\ sent' = ~Clear
          /\ phase' = IF Clear /\ Design # "rush" THEN "waiting" ELSE "poll"
          /\ deadline' = IF Design = "pollStart" THEN 10 ELSE receipt + 10
          /\ UNCHANGED <<reply,current,requests,receipt,waited>>
\* A restart between polls uses the same saved sent bit and deadline.
Due == /\ phase = "waiting" /\ phase' = "poll" /\ waited' = TRUE
       /\ UNCHANGED <<reply,current,sent,requests,receipt,deadline>>
Poll == /\ phase = "poll" /\ phase' = "done"
        /\ requests' = IF sent THEN requests ELSE requests + 1
        /\ sent' = TRUE /\ UNCHANGED <<reply,current,receipt,deadline,waited>>
Next == Answer \/ Due \/ Poll \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Answer) /\ WF_vars(Due) /\ WF_vars(Poll)
NoReplay == (~current \/ reply # "busy") => (sent /\ requests = 1)
Backoff == requests > 1 => waited /\ deadline >= receipt + 10
Retry == phase = "done" /\ current /\ reply = "busy" => requests = 2
Settles == <>(phase = "done")
=========================================================================
