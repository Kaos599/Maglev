-------------------------- MODULE PickerAction --------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Broken
VARIABLES owner, callbacks, inFlight, claim, crossed
vars == <<owner, callbacks, inFlight, claim, crossed>>
Presses == {1, 2, 3}
Kinds == {"start", "queue", "refresh"}
Init == /\ owner = 1
        /\ callbacks = [i \in Presses |-> [owner |-> 0, kind |-> "none"]]
        /\ inFlight = {} /\ claim = 0 /\ crossed = FALSE

Queue(i, kind) == /\ owner # 0 /\ callbacks[i].owner = 0
                  /\ callbacks' = [callbacks EXCEPT ![i] = [owner |-> owner, kind |-> kind]]
                  /\ UNCHANGED <<owner, inFlight, claim, crossed>>
Replace == /\ owner = 1 /\ owner' \in {0, 2}
           /\ UNCHANGED <<callbacks, inFlight, claim, crossed>>
Current == {i \in inFlight : callbacks[i].owner = owner}
Press(i) == /\ callbacks[i].owner # 0 /\ i \notin inFlight
            /\ callbacks[i].owner = owner \/ (Broken = "stale" /\ callbacks[i].kind # "refresh")
            /\ IF claim \in Current THEN Broken = "split" /\ callbacks[claim].kind # callbacks[i].kind ELSE TRUE
            /\ claim' = i /\ inFlight' = inFlight \cup {i}
            /\ crossed' = (crossed \/ callbacks[i].owner # owner)
            /\ UNCHANGED <<owner, callbacks>>
Finish(i) == /\ i \in inFlight /\ inFlight' = inFlight \ {i}
             /\ claim' = IF i = claim \/ Broken = "release" THEN 0 ELSE claim
             /\ callbacks' = [callbacks EXCEPT ![i].owner = 0]
             /\ UNCHANGED <<owner, crossed>>
Next == Replace \/ \E i \in Presses : Press(i) \/ Finish(i) \/ \E k \in Kinds : Queue(i, k)
Spec == Init /\ [][Next]_vars
CurrentOwner == ~crossed
ExclusiveAction == Cardinality(Current) <= 1
KeepsNewClaim == Current = {} \/ claim \in Current
=============================================================================
