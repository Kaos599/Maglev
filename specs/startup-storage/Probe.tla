------------------------------ MODULE Probe ------------------------------
EXTENDS FiniteSets, Naturals
CONSTANT Design
VARIABLES tree, busy, waiting, answer, verified, tries
vars == <<tree, busy, waiting, answer, verified, tries>>
Trees == {"A","B","C"}
Init == /\ tree = "A" /\ busy = {"A"} /\ waiting = TRUE
        /\ answer = "pending" /\ verified = FALSE /\ tries = 1
Reply == /\ waiting /\ waiting' = FALSE /\ busy' = busy \ {tree}
         /\ verified' \in BOOLEAN
         /\ answer' = IF verified' THEN "usable" ELSE "unavailable"
         /\ UNCHANGED <<tree, tries>>
Deadline == /\ waiting /\ Design # "inline"
            /\ waiting' = FALSE
            /\ answer' = IF Design = "optimistic" THEN "usable" ELSE "unavailable"
            /\ UNCHANGED <<tree, busy, verified, tries>>
Late == \E t \in busy :
          /\ ~waiting \/ t # tree
          /\ busy' = busy \ {t}
          /\ answer' = IF Design = "publishLate" THEN "usable" ELSE answer
          /\ UNCHANGED <<tree, waiting, verified, tries>>
Retry == /\ ~waiting /\ tries < 3 /\ tries' = tries + 1
         /\ tree' \in Trees
         /\ waiting' = (tree' \notin busy /\ (Cardinality(busy) < 2 \/ Design = "spawn"))
         /\ busy' = IF waiting' THEN busy \cup {tree'} ELSE busy
         /\ verified' = FALSE
         /\ answer' = IF waiting' THEN "pending" ELSE "unavailable"
Next == Reply \/ Deadline \/ Late \/ Retry \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Deadline)
Safe == (answer = "usable") => verified /\ ~waiting
Bounded == Cardinality(busy) <= 2
Returns == waiting ~> ~waiting
==========================================================================
