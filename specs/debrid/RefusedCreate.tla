--------------------------- MODULE RefusedCreate ---------------------------
EXTENDS Naturals
\* A create the service answers in a way Maglev does not know, on a service that
\* lists transfers by hash. The answer proves nothing, so the copy is looked up
\* a minute later. "Not there" makes another create safe, but a service that
\* always says no would get one a minute for good. The answers are counted on
\* disk, and the third one that left no copy ends the job with its reason.
CONSTANT Design
VARIABLES
  step,     \* "adding", "looking", "done" (the job has its copy) or "failed"
  counted,  \* disk: unknown answers since the job last had a copy
  creates   \* ghost: creates sent
vars == <<step, counted, creates>>
Tries == 3

Init == step = "adding" /\ counted = 0 /\ creates = 0

\* The answer either gives the copy or says something unknown.
Create ==
  /\ step = "adding" /\ creates' = creates + 1
  /\ \/ step' = "done" /\ counted' = 0
     \/ step' = "looking" /\ counted' = counted + 1

\* The copy can be there after all. Otherwise the job goes on or ends.
Look ==
  /\ step = "looking" /\ UNCHANGED creates
  /\ \/ step' = "done" /\ counted' = 0
     \/ /\ step' = IF counted >= Tries THEN "failed" ELSE "adding"
        /\ counted' = IF Design = "forgetsOnLookup" THEN 0 ELSE counted

\* Android closes Maglev and it starts again. Only the disk is left.
Restart ==
  /\ step \in {"adding", "looking"}
  /\ counted' = IF Design = "memory" THEN 0 ELSE counted
  /\ UNCHANGED <<step, creates>>

Next == Create \/ Look \/ Restart \/ (step \in {"done", "failed"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Create) /\ WF_vars(Look)
FewCreates == creates <= Tries
Ends == <>(step \in {"done", "failed"})
=============================================================================
