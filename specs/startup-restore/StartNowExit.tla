---- MODULE StartNowExit ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, open, focused, observedFocus, source, handledSource, callback,
          attempt, valid, retry, retryValid, claimed, navigations, bad, staleRetry
vars == <<phase, open, focused, observedFocus, source, handledSource, callback,
          attempt, valid, retry, retryValid, claimed, navigations, bad, staleRetry>>

Init == /\ phase = "idle" /\ open = TRUE /\ focused = TRUE /\ observedFocus = TRUE
        /\ source = "A" /\ handledSource = "A" /\ callback = "A" /\ attempt = "A"
        /\ valid = FALSE /\ retry = "none" /\ retryValid = FALSE /\ claimed = FALSE
        /\ navigations = 0 /\ bad = FALSE /\ staleRetry = FALSE

OwnsRoute == open /\ focused /\ handledSource = source /\ ~claimed
CanDispatch == /\ ~claimed
               /\ (IF Design = "passiveFocus" THEN observedFocus ELSE open /\ focused)
               /\ (handledSource = source \/ Design = "passiveSource")
Current == OwnsRoute /\ valid /\ attempt = source

Tap ==
    /\ phase = "idle" /\ CanDispatch
    /\ (callback = handledSource \/ Design = "unbound")
    /\ phase' = "cancel" /\ attempt' = callback /\ valid' = TRUE /\ retryValid' = FALSE
    /\ bad' = (bad \/ ~OwnsRoute \/ callback # source)
    /\ UNCHANGED <<open, focused, observedFocus, source, handledSource, callback,
                   retry, claimed, navigations, staleRetry>>

Replace ==
    /\ source = "A" /\ source' = "B"
    /\ UNCHANGED <<phase, open, focused, observedFocus, handledSource, callback,
                   attempt, valid, retry, retryValid, claimed, navigations, bad, staleRetry>>

HandleSource ==
    /\ handledSource # source /\ handledSource' = source
    /\ valid' = FALSE /\ retryValid' = FALSE
    /\ UNCHANGED <<phase, open, focused, observedFocus, source, callback, attempt,
                   retry, claimed, navigations, bad, staleRetry>>

Render ==
    /\ callback # handledSource /\ callback' = handledSource
    /\ UNCHANGED <<phase, open, focused, observedFocus, source, handledSource,
                   attempt, valid, retry, retryValid, claimed, navigations, bad, staleRetry>>

Blur ==
    /\ focused /\ focused' = FALSE
    /\ UNCHANGED <<phase, open, observedFocus, source, handledSource, callback,
                   attempt, valid, retry, retryValid, claimed, navigations, bad, staleRetry>>

ObserveBlur ==
    /\ ~focused /\ observedFocus
    /\ observedFocus' = FALSE /\ valid' = FALSE /\ retryValid' = FALSE
    /\ UNCHANGED <<phase, open, focused, source, handledSource, callback, attempt,
                   retry, claimed, navigations, bad, staleRetry>>

Focus ==
    /\ open /\ ~focused /\ ~observedFocus /\ focused' = TRUE /\ observedFocus' = TRUE
    /\ UNCHANGED <<phase, open, source, handledSource, callback, attempt, valid,
                   retry, retryValid, claimed, navigations, bad, staleRetry>>

SystemBack ==
    /\ open /\ open' = FALSE /\ focused' = FALSE
    /\ UNCHANGED <<phase, observedFocus, source, handledSource, callback, attempt,
                   valid, retry, retryValid, claimed, navigations, bad, staleRetry>>

HeaderBack ==
    /\ open /\ focused /\ (~claimed \/ Design = "doubleExit")
    /\ claimed' = TRUE /\ navigations' = IF navigations < 2 THEN navigations + 1 ELSE 2
    /\ UNCHANGED <<phase, open, focused, observedFocus, source, handledSource, callback,
                   attempt, valid, retry, retryValid, bad, staleRetry>>

CancelReply ==
    /\ phase = "cancel"
    /\ IF (CanDispatch /\ valid /\ attempt = handledSource) \/ (Design = "lateSubmit" /\ open)
       THEN /\ phase' = "add" /\ bad' = (bad \/ ~Current)
       ELSE /\ phase' = "idle" /\ UNCHANGED bad
    /\ UNCHANGED <<open, focused, observedFocus, source, handledSource, callback,
                   attempt, valid, retry, retryValid, claimed, navigations, staleRetry>>

AddReply ==
    /\ phase = "add"
    /\ IF (CanDispatch /\ valid /\ attempt = handledSource) \/ (Design = "lateNavigate" /\ open)
       THEN /\ phase' = "done" /\ claimed' = TRUE /\ navigations' = navigations + 1
            /\ bad' = (bad \/ ~Current)
       ELSE /\ phase' = "idle" /\ UNCHANGED <<bad, claimed, navigations>>
    /\ UNCHANGED <<open, focused, observedFocus, source, handledSource, callback,
                   attempt, valid, retry, retryValid, staleRetry>>

Restart ==
    /\ retry = "none" /\ phase = "idle" /\ OwnsRoute
    /\ retry' = "pending" /\ retryValid' = TRUE
    /\ UNCHANGED <<phase, open, focused, observedFocus, source, handledSource, callback,
                   attempt, valid, claimed, navigations, bad, staleRetry>>

RestartReply ==
    /\ retry = "pending" /\ retry' = "done"
    /\ IF OwnsRoute /\ (retryValid \/ Design = "lateRetry")
       THEN /\ phase' = "cancel" /\ attempt' = source /\ valid' = TRUE
            /\ staleRetry' = (staleRetry \/ ~retryValid)
       ELSE /\ UNCHANGED <<phase, attempt, valid, staleRetry>>
    /\ UNCHANGED <<open, focused, observedFocus, source, handledSource, callback,
                   retryValid, claimed, navigations, bad>>

Next == Tap \/ Replace \/ HandleSource \/ Render \/ Blur \/ ObserveBlur \/ Focus
        \/ SystemBack \/ HeaderBack \/ CancelReply \/ AddReply \/ Restart \/ RestartReply
Spec == Init /\ [][Next]_vars
NoStaleWork == ~bad
ExitOnce == navigations <= 1
NoStaleRetry == ~staleRetry
====
