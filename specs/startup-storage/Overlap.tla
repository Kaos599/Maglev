------------------------------ MODULE Overlap ------------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES pending, published, emitted, picker, provider
vars == <<pending, published, emitted, picker, provider>>

\* Two calls in one generation. The second observes a permission change.
Init == /\ pending = {1,2} /\ published = 0 /\ emitted = 0
        /\ picker = "waiting" /\ provider = "busy"
Finish == \E i \in pending :
          /\ pending' = pending \ {i}
          /\ LET accept == i > published \/ Design = "unordered"
             IN /\ published' = IF accept THEN i ELSE published
                /\ emitted' = IF accept THEN i ELSE emitted
          /\ UNCHANGED <<picker, provider>>
Reply == /\ provider = "busy" /\ provider' = "done"
         /\ picker' = IF picker = "waiting" THEN "name" ELSE picker
         /\ UNCHANGED <<pending, published, emitted>>
Fallback == /\ picker = "waiting" /\ Design # "blocking"
            /\ picker' = "fallback"
            /\ UNCHANGED <<provider, pending, published, emitted>>
Next == Finish \/ Reply \/ Fallback \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish) /\ WF_vars(Fallback)
Newest == /\ published = emitted
          /\ (2 \notin pending => published = 2)
          /\ (pending = {2} => published = 1)
PickerReturns == <>(picker # "waiting")
============================================================================
