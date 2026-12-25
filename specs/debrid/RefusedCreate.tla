--------------------------- MODULE RefusedCreate ---------------------------
EXTENDS Naturals
\* A create the service answers without giving a copy, on a service that lists
\* transfers by hash. An answer Maglev does not know proves nothing, so the copy
\* is looked up a minute later. "Not there" makes another create safe, but a
\* service that always says no would get one a minute for good. The unknown
\* answers are counted on disk, and the third one that left no copy ends the job
\* with its reason. "Already there" or "already queued" is no refusal, even when
\* the list does not show the torrent yet. Maglev keeps that on disk until it has
\* the copy: the job then waits through every such answer, and Remove says that a
\* copy may stay on the service.
CONSTANT Design
VARIABLES
  step,     \* "adding", "looking", "done" (the job has its copy), "failed", "limit",
            \* "warned" or "gone" (removed, with and without that warning)
  counted,  \* disk: unknown answers since the job last had a copy
  known,    \* disk: the service said it has the torrent, and there is no copy yet
  noes,     \* ghost: creates in a row that were turned down in any way
  there,    \* ghost: the service has the torrent, because it said so
  unsure,   \* ghost: a copy may be on the service, and no lookup has answered since
  blind     \* ghost: a create went out while that was so
vars == <<step, counted, known, noes, there, unsure, blind>>
Tries == 3

Init == step = "adding" /\ counted = 0 /\ known = FALSE /\ noes = 0 /\ there = FALSE
        /\ unsure = FALSE /\ blind = FALSE

HasCopy == step' = "done" /\ counted' = 0 /\ known' = FALSE /\ there' = FALSE

\* Creates the service turns down while it has the torrent say nothing about it.
TurnedDown == noes' = IF there THEN 0 ELSE noes + 1

Create ==
  /\ step = "adding" /\ blind' = (blind \/ unsure)
  /\ \/ HasCopy /\ noes' = 0 /\ unsure' = FALSE
     \* An answer Maglev does not know.
     \/ /\ step' = "looking" /\ counted' = IF known THEN 0 ELSE counted + 1
        /\ TurnedDown /\ unsure' = TRUE /\ UNCHANGED <<known, there>>
     \* The service has the torrent already, or has it in its queue.
     \/ /\ step' = "looking" /\ noes' = 0 /\ there' = TRUE /\ known' = TRUE /\ unsure' = TRUE
        /\ counted' = IF Design = "countsQueued" THEN counted + 1 ELSE 0
     \* The account is full, or its allowance is used. This create added nothing, but
     \* the torrent of an earlier one can still be in the queue.
     \/ /\ step' = IF known \/ Design = "resendsQuota" THEN "looking" ELSE "limit"
        /\ TurnedDown /\ unsure' = known /\ UNCHANGED <<counted, known, there>>

\* The hour's creates are kept for torrents the service doesn't have. It has this one,
\* so the job reads the list again and sends nothing.
Hold ==
  /\ step = "adding" /\ known /\ step' = "looking" /\ unsure' = TRUE
  /\ UNCHANGED <<counted, known, noes, there, blind>>

\* The copy can be there after all. Otherwise the job goes on or ends.
Look ==
  /\ step = "looking" /\ unsure' = FALSE /\ UNCHANGED blind
  /\ \/ HasCopy /\ noes' = 0
     \/ /\ step' = IF counted >= Tries THEN "failed" ELSE "adding"
        /\ counted' = IF Design = "forgetsOnLookup" THEN 0 ELSE counted
        /\ known' = (known /\ Design # "forgetsThere")
        /\ UNCHANGED <<noes, there>>

\* You tap Try again. A failed job can have a copy it never heard of, so it looks first.
TryAgain ==
  /\ step \in {"failed", "limit"}
  /\ step' = IF (step = "limit" /\ ~known) \/ Design = "sendsAgain" THEN "adding" ELSE "looking"
  /\ unsure' = (step = "failed" \/ known)
  /\ counted' = 0 /\ noes' = 0 /\ UNCHANGED <<known, there, blind>>

\* You tap Remove or Download directly.
Remove ==
  /\ step \in {"adding", "looking", "failed", "limit"}
  /\ step' = IF known THEN "warned" ELSE "gone"
  /\ UNCHANGED <<counted, known, noes, there, unsure, blind>>

\* Android closes Maglev and it starts again. Only the disk is left.
Restart ==
  /\ step \in {"adding", "looking"}
  /\ counted' = IF Design = "memory" THEN 0 ELSE counted
  /\ UNCHANGED <<step, known, noes, there, unsure, blind>>

Stopped == step \in {"done", "failed", "limit", "warned", "gone"}
Next == Create \/ Hold \/ Look \/ Restart \/ TryAgain \/ Remove \/ (Stopped /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Create) /\ WF_vars(Look)
FewCreates == noes <= Tries
NotGivenUp == step \in {"failed", "limit"} => ~there
Warned == step = "gone" => ~there
LooksFirst == ~blind
Ends == <>Stopped \/ []<>there
=============================================================================
