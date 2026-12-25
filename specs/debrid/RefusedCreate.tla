--------------------------- MODULE RefusedCreate ---------------------------
EXTENDS Naturals
\* A create the service answers without giving a copy, on a service that lists
\* transfers by hash. An answer Maglev does not know proves nothing, so the copy
\* is looked up a minute later. "Not there" makes another create safe, but a
\* service that always says no would get one a minute for good. The unknown
\* answers are counted on disk, and the third one that left no copy ends the job
\* with its reason. "Already there" or "already queued" is no refusal, even when
\* the list does not show the torrent yet: the job then waits for it.
CONSTANT Design
VARIABLES
  step,     \* "adding", "looking", "done" (the job has its copy), "failed" or "limit"
  counted,  \* disk: unknown answers since the job last had a copy
  noes,     \* ghost: creates in a row that were turned down in any way
  there,     \* ghost: the last create's answer said the service has the torrent
  unsure,   \* ghost: a copy may be on the service, and no lookup has answered since
  blind     \* ghost: a create went out while that was so
vars == <<step, counted, noes, there, unsure, blind>>
Tries == 3

Init == step = "adding" /\ counted = 0 /\ noes = 0 /\ there = FALSE
        /\ unsure = FALSE /\ blind = FALSE

HasCopy == step' = "done" /\ counted' = 0 /\ there' = FALSE

Create ==
  /\ step = "adding" /\ blind' = (blind \/ unsure)
  /\ \/ HasCopy /\ noes' = 0 /\ unsure' = FALSE
     \* An answer Maglev does not know.
     \/ /\ step' = "looking" /\ counted' = counted + 1
        /\ noes' = noes + 1 /\ there' = FALSE /\ unsure' = TRUE
     \* The service has the torrent already, or has it in its queue.
     \/ /\ step' = "looking" /\ noes' = 0 /\ there' = TRUE /\ unsure' = TRUE
        /\ counted' = IF Design = "countsQueued" THEN counted + 1 ELSE 0
     \* A definite no: the account is full, or its allowance is used. Nothing was added.
     \/ /\ step' = IF Design = "resendsQuota" THEN "looking" ELSE "limit"
        /\ noes' = noes + 1 /\ there' = FALSE /\ unsure' = FALSE /\ UNCHANGED counted

\* The copy can be there after all. Otherwise the job goes on or ends.
Look ==
  /\ step = "looking" /\ unsure' = FALSE /\ UNCHANGED blind
  /\ \/ HasCopy /\ noes' = 0
     \/ /\ step' = IF counted >= Tries THEN "failed" ELSE "adding"
        /\ counted' = IF Design = "forgetsOnLookup" THEN 0 ELSE counted
        /\ UNCHANGED <<noes, there>>

\* You tap Try again. A failed job can have a copy it never heard of, so it looks first.
TryAgain ==
  /\ step \in {"failed", "limit"}
  /\ step' = IF step = "limit" \/ Design = "sendsAgain" THEN "adding" ELSE "looking"
  /\ unsure' = (step = "failed")
  /\ counted' = 0 /\ noes' = 0 /\ there' = FALSE /\ UNCHANGED blind

\* Android closes Maglev and it starts again. Only the disk is left.
Restart ==
  /\ step \in {"adding", "looking"}
  /\ counted' = IF Design = "memory" THEN 0 ELSE counted
  /\ UNCHANGED <<step, noes, there, unsure, blind>>

Stopped == step \in {"done", "failed", "limit"}
Next == Create \/ Look \/ Restart \/ TryAgain \/ (Stopped /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Create) /\ WF_vars(Look)
FewCreates == noes <= Tries
NotGivenUp == step = "failed" => ~there
LooksFirst == ~blind
Ends == <>Stopped \/ []<>there
=============================================================================
