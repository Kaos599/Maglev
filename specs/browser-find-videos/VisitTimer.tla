--------------------------- MODULE VisitTimer ---------------------------
CONSTANT DESIGN
VARIABLES document, committed, armed, started
vars == <<document, committed, armed, started>>
\* Same URL, eligible tab and available allowance throughout. One reload.
Init == /\ document = 1 /\ committed = TRUE /\ armed = 1 /\ started = "idle"
Loading == /\ document = 1 /\ committed /\ committed' = FALSE
           /\ UNCHANGED <<document, armed, started>>
Replace == /\ document = 1 /\ document' = 2 /\ committed' \in BOOLEAN
           /\ UNCHANGED <<armed, started>>
Commit == /\ document = 2 /\ ~committed /\ committed' = TRUE
          /\ UNCHANGED <<document, armed, started>>
\* The two page events may coalesce before React sees either.
Render == /\ document = 2 /\ committed /\ armed = 1
          /\ armed' = IF DESIGN = "reuse" THEN 1 ELSE 2
          /\ UNCHANGED <<document, committed, started>>
Expire == /\ started = "idle"
          /\ (committed \/ DESIGN = "unchecked")
          /\ (armed = document \/ DESIGN = "address")
          /\ started' = IF ~committed THEN "uncommitted" ELSE IF armed # document THEN "stale" ELSE "valid"
          /\ UNCHANGED <<document, committed, armed>>
Next == Loading \/ Replace \/ Commit \/ Render \/ Expire \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Render)
CommittedOnly == started # "uncommitted"
CurrentOnly == started # "stale"
FreshTimer == (document = 2 /\ committed) ~> (armed = 2)
====
