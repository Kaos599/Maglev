----------------------------- MODULE LostCreate -----------------------------
EXTENDS Naturals
\* A create with no answer on a service that lists transfers by hash. The
\* service may still be making the copy, and a listed row may be unreadable.
\* Maglev looks the hash up before it sends another create.
\* Assumption: a create the service accepted is listed within the wait. No
\* client can prove this for a service without idempotent creates.
CONSTANT Design
VARIABLES step, remote, readable, copies, sent
vars == <<step, remote, readable, copies, sent>>

Init ==
  /\ step = "waiting" /\ remote \in {"none", "landing"} /\ readable \in BOOLEAN
  /\ copies = (IF remote = "none" THEN 0 ELSE 1) /\ sent = TRUE

Lands ==
  /\ remote = "landing" /\ remote' = "listed"
  /\ UNCHANGED <<step, readable, copies, sent>>

WaitOver ==
  /\ step = "waiting" /\ (remote # "landing" \/ Design = "rush")
  /\ step' = "looking" /\ UNCHANGED <<remote, readable, copies, sent>>

\* A match resumes that transfer. An unreadable row leaves the question open.
Look ==
  /\ step = "looking"
  /\ IF ~readable /\ Design # "skipRow"
       THEN /\ readable' = TRUE /\ UNCHANGED <<step, sent>>
       ELSE /\ step' = IF remote = "listed" /\ readable THEN "done" ELSE "adding"
            /\ sent' = FALSE /\ UNCHANGED readable
  /\ UNCHANGED <<remote, copies>>

AddAgain ==
  /\ step = "adding" /\ step' = "done" /\ copies' = copies + 1
  /\ UNCHANGED <<remote, readable, sent>>

Next == Lands \/ WaitOver \/ Look \/ AddAgain \/ (step = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Lands) /\ WF_vars(WaitOver)
        /\ WF_vars(Look) /\ WF_vars(AddAgain)
OneCopy == copies <= 1
Recovers == <>(step = "done" /\ copies = 1)
=============================================================================
