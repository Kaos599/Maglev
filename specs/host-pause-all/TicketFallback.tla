---- MODULE TicketFallback ----
CONSTANT Design
VARIABLES ticket, start, pauseRequested, member
vars == <<ticket, start, pauseRequested, member>>

Init ==
    /\ ticket = "hidden" /\ start = "ready"
    /\ pauseRequested = FALSE /\ member = FALSE

LostReceipts ==
    /\ ticket = "hidden"
    /\ ticket' = IF Design = "hide-missing" THEN "stranded" ELSE "paused"
    /\ UNCHANGED <<start, pauseRequested, member>>

RollbackFails ==
    /\ ticket = "hidden"
    /\ ticket' = IF Design = "hide-journal" THEN "stranded" ELSE "paused"
    /\ UNCHANGED <<start, pauseRequested, member>>

BeginResume ==
    /\ start = "ready" /\ start' = "calling"
    /\ UNCHANGED <<ticket, pauseRequested, member>>

TapPause ==
    /\ start = "calling" /\ ~pauseRequested
    /\ pauseRequested' = TRUE
    /\ UNCHANGED <<ticket, start, member>>

ResumeReplies ==
    /\ start = "calling"
    /\ start' = IF pauseRequested /\ Design # "miss-late" THEN "compensating" ELSE "running"
    /\ UNCHANGED <<ticket, pauseRequested, member>>

PauseAndRemember ==
    /\ start = "compensating" /\ start' = "paused"
    /\ member' = (Design # "miss-membership")
    /\ UNCHANGED <<ticket, pauseRequested>>

Next == LostReceipts \/ RollbackFails \/ BeginResume \/ TapPause \/ ResumeReplies \/ PauseAndRemember
Spec == Init /\ [][Next]_vars /\ WF_vars(ResumeReplies) /\ WF_vars(PauseAndRemember)

FallbackVisible == ticket # "stranded"
LatePauseSettled == pauseRequested /\ start \in {"running", "paused"} => (start = "paused" /\ member)
LatePauseProgress == pauseRequested ~> (start = "paused" /\ member)
====
