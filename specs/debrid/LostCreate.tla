----------------------------- MODULE LostCreate -----------------------------
EXTENDS Naturals
\* A create with no answer on a service that lists transfers by hash. The
\* service may still be making the copy, and a listed row may be unreadable.
\* Maglev waits a minute, then looks the hash up before it sends another create.
\* The end of that minute is on disk from the moment the create leaves, because
\* Android can close Maglev while the create is in flight, and because you can
\* sign out and in again, or remove the row and add the torrent again. None of
\* these changes what the service is still doing.
\* Assumption: a create the service accepted is listed within the wait. No
\* client can prove this for a service without idempotent creates.
CONSTANT Design
VARIABLES
  step,     \* "flight" (sent, no answer yet), "waiting", "looking", "adding" or "done"
  remote, readable, copies, sent,
  deadline  \* disk: TRUE while the end of the wait is saved with the job
vars == <<step, remote, readable, copies, sent, deadline>>

Init ==
  /\ step \in {"flight", "waiting"} /\ remote \in {"none", "landing"} /\ readable \in BOOLEAN
  /\ copies = (IF remote = "none" THEN 0 ELSE 1) /\ sent = TRUE
  /\ deadline = (step = "waiting" \/ Design # "savedLate")

Lands ==
  /\ remote = "landing" /\ remote' = "listed"
  /\ UNCHANGED <<step, readable, copies, sent, deadline>>

\* The request ends with no answer. The wait starts again from here.
NoAnswer ==
  /\ step = "flight" /\ step' = "waiting" /\ deadline' = TRUE
  /\ UNCHANGED <<remote, readable, copies, sent>>

\* Android closes Maglev and it starts again. Only the disk is left.
Restart ==
  /\ step \in {"flight", "waiting"} /\ step' = "waiting"
  /\ UNCHANGED <<remote, readable, copies, sent, deadline>>

\* You sign out and in again with the same account.
NewSession ==
  /\ step \in {"flight", "waiting"} /\ step' = "waiting"
  /\ deadline' = (deadline /\ Design # "clearedBySignIn")
  /\ UNCHANGED <<remote, readable, copies, sent>>

\* You remove the row and add the same torrent on the same account. A row whose
\* create is still in flight can't be removed.
RemoveAndAdd ==
  /\ step = "waiting" /\ step' = "waiting"
  /\ deadline' = (deadline /\ Design # "clearedByRemove")
  /\ UNCHANGED <<remote, readable, copies, sent>>

\* With no saved deadline the job goes straight on.
WaitOver ==
  /\ step = "waiting" /\ (remote # "landing" \/ ~deadline \/ Design = "rush")
  /\ step' = "looking" /\ UNCHANGED <<remote, readable, copies, sent, deadline>>

\* A match resumes that transfer. An unreadable row leaves the question open.
Look ==
  /\ step = "looking"
  /\ IF ~readable /\ Design # "skipRow"
       THEN /\ readable' = TRUE /\ UNCHANGED <<step, sent, deadline>>
       ELSE /\ step' = IF remote = "listed" /\ readable THEN "done" ELSE "adding"
            /\ sent' = FALSE /\ deadline' = FALSE /\ UNCHANGED readable
  /\ UNCHANGED <<remote, copies>>

AddAgain ==
  /\ step = "adding" /\ step' = "done" /\ copies' = copies + 1
  /\ UNCHANGED <<remote, readable, sent, deadline>>

Next == Lands \/ NoAnswer \/ Restart \/ NewSession \/ RemoveAndAdd \/ WaitOver \/ Look \/ AddAgain
        \/ (step = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Lands) /\ WF_vars(NoAnswer) /\ WF_vars(WaitOver)
        /\ WF_vars(Look) /\ WF_vars(AddAgain)
OneCopy == copies <= 1
Recovers == <>(step = "done" /\ copies = 1)
=============================================================================
