---- MODULE Identity ----
CONSTANT Design
VARIABLES key, verified, request, cache, transfer, owner, owned
vars == <<key,verified,request,cache,transfer,owner,owned>>
Init == /\ key = "A" /\ verified = FALSE /\ request = "" /\ cache = ""
        /\ transfer = "" /\ owner = "" /\ owned = FALSE
Start == /\ key # "off" /\ request = "" /\ request' = key
         /\ UNCHANGED <<key,verified,cache,transfer,owner,owned>>
Replace == /\ key # "B" /\ key' \in (IF key = "A" THEN {"off","B"} ELSE {"B"}) /\ verified' = FALSE /\ cache' = ""
           /\ UNCHANGED <<request,transfer,owner,owned>>
Reply == /\ request # "" /\ request' = ""
         /\ cache' = IF request = key \/ Design = "cache" THEN request ELSE cache
         /\ UNCHANGED <<key,verified,transfer,owner,owned>>
Verify == /\ key # "off" /\ verified' = TRUE /\ UNCHANGED <<key,request,cache,transfer,owner,owned>>
Create == /\ key # "off" /\ transfer = "" /\ (verified \/ Design = "cold")
          /\ owner' = IF verified THEN key ELSE ""
          /\ transfer' = "T1" /\ owned' = TRUE
          /\ UNCHANGED <<key,verified,request,cache>>
Lookup == /\ transfer = "T1" /\ key = owner /\ verified
          /\ transfer' \in {"T1","T2","gone"}
          /\ owned' = (transfer' = transfer \/ Design = "transfer")
          /\ UNCHANGED <<key,verified,request,cache,owner>>
Spec == Init /\ [][Start \/ Replace \/ Reply \/ Verify \/ Create \/ Lookup]_vars
        /\ WF_vars(key = "off" /\ Replace) /\ WF_vars(Verify) /\ WF_vars(Create) /\ WF_vars(Reply)
Verified == transfer # "" => owner # ""
Owned == owned => transfer = "T1"
Current == cache = "" \/ cache = key
Progress == <>(transfer # "") /\ (request # "" ~> request = "")
====
