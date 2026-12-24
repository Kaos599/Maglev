-------------------------- MODULE HandoffTiming --------------------------
EXTENDS Naturals
CONSTANT UseDispatchTime
VARIABLES back, approval, dispatch, issue, phase
vars == <<back, approval, dispatch, issue, phase>>
\* Quantized boundary cases in ms from the gesture. Owner stays current,
\* no listener wins and the final index and policy are still valid.
Init == /\ back \in {200,1000,1001}
        /\ approval \in {100,800,1500,1501}
        /\ dispatch \in {1150,1500,1501}
        /\ issue \in {1500,1501}
        /\ phase = "pending"
Decide == /\ phase = "pending"
          /\ phase' = IF back <= 1000 /\ approval <= 1500 /\
                         (approval <= back \/ (dispatch >= approval /\
                           dispatch <= IF UseDispatchTime THEN 1000 ELSE 1500))
                      THEN "queued" ELSE "closed"
          /\ UNCHANGED <<back, approval, dispatch, issue>>
Publish == /\ phase = "queued"
           /\ phase' = IF issue <= 1500 THEN "offered" ELSE "closed"
           /\ UNCHANGED <<back, approval, dispatch, issue>>
Next == Decide \/ Publish \/ (phase \in {"offered","closed"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Decide) /\ WF_vars(Publish)
OnTime == (issue <= 1500 /\ back <= 1000 /\ approval <= 1500 /\
           (approval <= back \/ (dispatch >= approval /\ dispatch <= 1500))) => <>(phase = "offered")
NoLateHistory == phase = "offered" => back <= 1000 /\ issue <= 1500
=============================================================================
