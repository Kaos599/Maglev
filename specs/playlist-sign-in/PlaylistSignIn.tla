--------------------------- MODULE PlaylistSignIn ---------------------------
EXTENDS Naturals

(* Automatic playlist read. Explicit private and signed-out reads do not
   participate. Write is the grant recheck in SignInFiles.write. *)
VARIABLES eligible, authorised, publicCandidate, step, account, plain, invalid
vars == <<eligible, authorised, publicCandidate, step, account, plain, invalid>>
Init == /\ eligible \in BOOLEAN
        /\ authorised \in BOOLEAN
        /\ publicCandidate \in BOOLEAN
        /\ step = "start"
        /\ account = 0 /\ plain = 0 /\ invalid = FALSE
Revoke == /\ authorised /\ authorised' = FALSE
          /\ UNCHANGED <<eligible, publicCandidate, step, account, plain, invalid>>
Start == /\ step = "start"
         /\ step' = IF eligible /\ authorised THEN "write" ELSE "anonymous"
         /\ UNCHANGED <<eligible, authorised, publicCandidate, account, plain, invalid>>
Write == /\ step = "write"
         /\ step' = IF authorised THEN "signed" ELSE "stop"
         /\ account' = IF authorised THEN 1 ELSE 0
         /\ invalid' = (account' > 0 /\ ~(eligible /\ authorised))
         /\ UNCHANGED <<eligible, authorised, publicCandidate, plain>>
Signed == /\ step = "signed"
          /\ step' \in (IF publicCandidate /\ authorised THEN {"anonymous","stop"} ELSE {"stop"})
          /\ UNCHANGED <<eligible, authorised, publicCandidate, account, plain, invalid>>
Anonymous == /\ step = "anonymous"
             /\ plain' = plain + 1 /\ step' = "stop"
             /\ UNCHANGED <<eligible, authorised, publicCandidate, account, invalid>>
Next == Start \/ Write \/ Signed \/ Anonymous \/ Revoke \/ (step = "stop" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Consent == ~invalid
Once == account <= 1 /\ plain <= 1
BoundedFallback == (account > 0 /\ plain > 0) => publicCandidate
=============================================================================
