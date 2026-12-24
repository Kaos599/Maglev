--------------------- MODULE BrowserPick ---------------------
EXTENDS Naturals
CONSTANT DESIGN
\* One eligible tap, one different URL, one external open and up to two deliveries.
VARIABLES stage, ticket, count, bad, stopped, launched
vars == <<stage,ticket,count,bad,stopped,launched>>
Init == /\ stage = "idle" /\ ticket = FALSE /\ count = 0 /\ bad = FALSE
        /\ stopped = FALSE /\ launched = FALSE
Tap == /\ stage = "idle" /\ stage' = "opening" /\ ticket' = TRUE
       /\ UNCHANGED <<count,bad,stopped,launched>>
Open == /\ stage \in {"idle","opening","returned"} /\ count < 2
        /\ \E source \in {"match","external","wrongUrl","expired"} :
             LET valid == source = "match" /\ ticket
                 run == (valid /\ DESIGN # "manual") \/ (DESIGN = "marker" /\ source = "external")
                              \/ (DESIGN = "wrong" /\ source = "wrongUrl" /\ ticket)
             IN /\ stage' = IF run THEN "waiting" ELSE IF valid THEN "missed" ELSE "done"
                /\ bad' = (run /\ ~valid)
                /\ count' = IF run THEN count + 1 ELSE count
        /\ ticket' = (DESIGN = "reuse" /\ ticket)
        /\ UNCHANGED <<stopped,launched>>
Stop == /\ stage = "waiting" /\ ~stopped /\ stopped' = TRUE
        /\ UNCHANGED <<stage,ticket,count,bad,launched>>
Acquire == /\ stage = "waiting" /\ stage' = "returned"
           /\ launched' = (~stopped \/ DESIGN = "late")
           /\ UNCHANGED <<ticket,count,bad,stopped>>
Next == Tap \/ Open \/ Stop \/ Acquire \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Acquire)
Opens == stage # "missed"
Trusted == ~bad
Once == count <= 1
NoLateLaunch == ~(stopped /\ launched)
Settles == (stage = "waiting") ~> (stage = "returned")
=============================================================================
