---------------------------- MODULE ReturnAccount ----------------------------
EXTENDS Naturals
\* Premiumize has no lookup by hash. A job sent on one account was stopped by a
\* sign-in to another. The user signs back in to the first account and taps
\* Send again. The kept receipt names the first transfer, or records a create
\* with no answer. The transfer can also be deleted on the website.
CONSTANT Design
VARIABLES step, receipt, copies, seenGone
vars == <<step, receipt, copies, seenGone>>

Init ==
  /\ step = "otherAccount" /\ receipt \in {"id", "unanswered"}
  /\ copies \in (IF receipt = "id" THEN {1} ELSE {0, 1}) /\ seenGone = FALSE

SignBackIn ==
  /\ step = "otherAccount" /\ step' = "firstAccount"
  /\ UNCHANGED <<receipt, copies, seenGone>>
SendAgain ==
  /\ step = "firstAccount" /\ step' = "adding"
  /\ UNCHANGED <<receipt, copies, seenGone>>
DeletedOnWebsite ==
  /\ copies = 1 /\ step # "done" /\ copies' = 0
  /\ UNCHANGED <<step, receipt, seenGone>>

\* Resume a named transfer. Stop on an unanswered create. Otherwise create.
Add ==
  /\ step = "adding"
  /\ IF receipt = "none" \/ Design = "forget"
       THEN step' = "done" /\ copies' = copies + 1
       ELSE /\ step' = (IF receipt = "id" THEN "using" ELSE "stopped")
            /\ UNCHANGED copies
  /\ UNCHANGED <<receipt, seenGone>>
Poll ==
  /\ step = "using"
  /\ step' = (IF copies = 0 THEN "gone" ELSE "done") /\ seenGone' = (copies = 0)
  /\ UNCHANGED <<receipt, copies>>
SendAgainAfterGone ==
  /\ step = "gone" /\ step' = "adding"
  /\ receipt' = (IF Design = "keepGone" THEN receipt ELSE "none")
  /\ UNCHANGED <<copies, seenGone>>

Next == SignBackIn \/ SendAgain \/ DeletedOnWebsite \/ Add \/ Poll \/ SendAgainAfterGone
        \/ (step \in {"done", "stopped"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(SignBackIn) /\ WF_vars(SendAgain)
        /\ WF_vars(Add) /\ WF_vars(Poll) /\ WF_vars(SendAgainAfterGone)
OneCopy == copies <= 1
FreshAfterGone == step = "adding" /\ seenGone => receipt = "none"
Settles == <>(step \in {"done", "stopped"})
=============================================================================
