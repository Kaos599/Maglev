------------------------------- MODULE FilePoll -------------------------------
EXTENDS Naturals
CONSTANT Design

\* requested and offered count generations in the proof. The app needs one bit
\* because polls never overlap and one snapshot covers all preceding requests.
VARIABLES requested, offered, pending, reading, cut, claimed
vars == <<requested, offered, pending, reading, cut, claimed>>

Init == /\ requested = 0 /\ offered = 0 /\ pending = FALSE
        /\ reading = FALSE /\ cut = 0 /\ claimed = FALSE

Request == /\ requested < 2
           /\ requested' = requested + 1 /\ pending' = TRUE
           /\ UNCHANGED <<offered, reading, cut, claimed>>

Read == /\ ~reading /\ reading' = TRUE /\ cut' = requested
        /\ claimed' = (Design # "late" /\ pending)
        /\ pending' = (Design = "late" /\ pending)
        /\ UNCHANGED <<requested, offered>>

Finish == /\ reading /\ reading' = FALSE /\ claimed' = FALSE /\ cut' = 0
          /\ UNCHANGED requested

Success == /\ Finish
           /\ offered' = IF claimed \/ (Design = "late" /\ pending) THEN cut ELSE offered
           /\ pending' = (Design # "late" /\ pending)

Failure == /\ Finish
           /\ pending' = (pending \/ (Design # "forget" /\ claimed))
           /\ UNCHANGED offered

Next == Request \/ Read \/ Success \/ Failure
Spec == Init /\ [][Next]_vars
NoLostRequest == requested = offered \/ pending \/ (claimed /\ cut = requested)
FreshOnSuccess == [][Success => offered' = cut]_vars
=============================================================================
