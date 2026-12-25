----------------------- MODULE CreationReceiptReinstall -----------------------
\* Keep the verified account, key text, policy and exact created ID fixed.
\* The same key can be reinstalled once, before dispatch or during transport.
\* The same dispatch gate applies to an initial call and one provider retry.
CONSTANT Design
VARIABLES phase, session, captured, receipt, retried, staleDispatch
vars == <<phase, session, captured, receipt, retried, staleDispatch>>

Init ==
    /\ phase = "idle"
    /\ session = "original"
    /\ captured = "none"
    /\ receipt = TRUE
    /\ retried = FALSE
    /\ staleDispatch = FALSE

Queue ==
    /\ phase = "idle"
    /\ phase' = "paced"
    /\ captured' = session
    /\ UNCHANGED <<session, receipt, retried, staleDispatch>>

Reinstall ==
    /\ phase \in {"idle", "paced", "sent"}
    /\ session = "original"
    /\ session' = "reinstalled"
    /\ UNCHANGED <<phase, captured, receipt, retried, staleDispatch>>

Dispatch ==
    /\ phase = "paced"
    /\ phase' = IF captured = session \/ Design = "keyText" \/ (retried /\ Design = "keyTextRetry")
                THEN "sent" ELSE "idle"
    /\ staleDispatch' = (staleDispatch \/ (phase' = "sent" /\ captured # session))
    /\ UNCHANGED <<session, captured, receipt, retried>>

RetryAfterRefusal ==
    /\ phase = "sent"
    /\ ~retried
    /\ phase' = "paced"
    /\ retried' = TRUE
    /\ UNCHANGED <<session, captured, receipt, staleDispatch>>

\* A targeted confirmation settles the original receipt even when the session
\* ended while the request was on the wire. An obsolete error cannot charge a
\* failed removal to the reinstalled session. A fresh evaluation is still due.
Reply ==
    /\ phase = "sent"
    /\ \/ /\ phase' = "removed"
          /\ receipt' = FALSE
       \/ /\ phase' = IF captured = session \/ Design = "lateFailure" THEN "failed" ELSE "idle"
          /\ UNCHANGED receipt
    /\ UNCHANGED <<session, captured, retried, staleDispatch>>

Next == Queue \/ Reinstall \/ Dispatch \/ RetryAfterRefusal \/ Reply
Spec == Init /\ [][Next]_vars /\ WF_vars(Queue) /\ WF_vars(Dispatch) /\ WF_vars(Reply)

NoStaleDispatch == ~staleDispatch
NoStaleFailure == phase = "failed" => captured = session
KeepUntilConfirmed == receipt = (phase # "removed")
Settles == <>(phase \in {"removed", "failed"})
=============================================================================
