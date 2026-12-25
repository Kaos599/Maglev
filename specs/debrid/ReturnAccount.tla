---------------------------- MODULE ReturnAccount ----------------------------
EXTENDS Naturals
\* Premiumize has no lookup by hash. A job sent on one account was stopped by a
\* sign-in to another. The user signs back in to the first account and taps
\* Send again. The kept receipt names the first transfer, or records a create
\* with no answer. The transfer, or only its file, can also be deleted on the
\* website. A link that is refused as gone does not say that the transfer is.
CONSTANT Design
VARIABLES step, receipt, first, second, seenGone
vars == <<step, receipt, first, second, seenGone>>

\* The job has a receipt from the other account, or uses its first transfer and
\* has none yet.
Init ==
  /\ receipt \in {"id", "unanswered", "none"}
  /\ step = (IF receipt = "none" THEN "using" ELSE "otherAccount")
  /\ first \in (IF receipt = "unanswered" THEN {"none", "whole"} ELSE {"whole"})
  /\ second = 0 /\ seenGone = FALSE

SignBackIn ==
  /\ step = "otherAccount" /\ step' = "firstAccount"
  /\ UNCHANGED <<receipt, first, second, seenGone>>
SendAgain ==
  /\ step = "firstAccount" /\ step' = "adding"
  /\ UNCHANGED <<receipt, first, second, seenGone>>
DeletedOnWebsite ==
  /\ first # "none" /\ step # "done" /\ first' = "none"
  /\ UNCHANGED <<step, receipt, second, seenGone>>
FileDeletedOnWebsite ==
  /\ first = "whole" /\ step # "done" /\ first' = "noFile"
  /\ UNCHANGED <<step, receipt, second, seenGone>>

\* Resume a named transfer. Stop on an unanswered create. Otherwise create.
\* A spent receipt is only there to show what is left on the account.
Add ==
  /\ step = "adding"
  /\ IF receipt \in {"none", "spent"} \/ Design = "forget"
       THEN step' = "done" /\ second' = second + 1
       ELSE /\ step' = (IF receipt = "id" THEN "using" ELSE "stopped")
            /\ UNCHANGED second
  /\ UNCHANGED <<receipt, first, seenGone>>
\* The list still has a transfer whose file was deleted, so that one is not gone.
Poll ==
  /\ step = "using"
  /\ LET missing == first = "none" \/ (Design = "fileIsGone" /\ first = "noFile")
     IN step' = (IF missing THEN "gone" ELSE "linking") /\ seenGone' = missing
  /\ UNCHANGED <<receipt, first, second>>
GetLink ==
  /\ step = "linking" /\ step' = (IF first = "whole" THEN "done" ELSE "linkGone")
  /\ UNCHANGED <<receipt, first, second, seenGone>>
SendAgainAfterGone ==
  /\ step = "gone" /\ step' = "adding"
  /\ receipt' = (IF Design = "keepGone" THEN receipt ELSE "none")
  /\ UNCHANGED <<first, second, seenGone>>
SendAgainAfterLinkGone ==
  /\ step = "linkGone" /\ step' = "adding"
  /\ receipt' = (IF Design = "dropOnLink" \/ (Design = "onlyOld" /\ receipt = "none")
                  THEN "none" ELSE "spent")
  /\ UNCHANGED <<first, second, seenGone>>

Next == SignBackIn \/ SendAgain \/ DeletedOnWebsite \/ FileDeletedOnWebsite \/ Add \/ Poll
        \/ GetLink \/ SendAgainAfterGone \/ SendAgainAfterLinkGone
        \/ (step \in {"done", "stopped"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(SignBackIn) /\ WF_vars(SendAgain)
        /\ WF_vars(Add) /\ WF_vars(Poll) /\ WF_vars(GetLink)
        /\ WF_vars(SendAgainAfterGone) /\ WF_vars(SendAgainAfterLinkGone)
\* A second transfer never joins one that still has the file.
OneCopy == second = 0 \/ first # "whole"
\* The job itself names the first transfer until it is sent again.
Named == step \in {"using", "linking", "linkGone", "gone"} \/ (step = "done" /\ second = 0)
\* What is left on the account stays on show.
LeftoverShown == first = "none" \/ receipt # "none" \/ Named
FreshAfterGone == step = "adding" /\ seenGone => receipt = "none"
Settles == <>(step \in {"done", "stopped"})
=============================================================================
