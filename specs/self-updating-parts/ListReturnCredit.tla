------------------------- MODULE ListReturnCredit -------------------------
EXTENDS Naturals
\* Reserve: foreground.attempt chooses rows. Expire: either stored credit passes its deadline.
\* Dispatch: runListCheck's final network check, with a stale reservation retried by foreground.attempt.
\* Finish: result notifications and runListCheck.markChecked. Retry: a later foreground visit.
\* This bounded model abstracts source failure, cancellation, manual checks and transport drainage;
\* ListReturn.tla and the executable checks cover those separately.
CONSTANT Broken
VARIABLES phase, sourceFresh, filterFresh, reservedSource, startedSource, filterRuns, charged, offline, bad, badDispatch
vars == <<phase, sourceFresh, filterFresh, reservedSource, startedSource, filterRuns, charged, offline, bad, badDispatch>>
Init == /\ phase = "idle" /\ sourceFresh = TRUE /\ filterFresh = FALSE
        /\ reservedSource = FALSE /\ startedSource = FALSE /\ filterRuns = 0
        /\ charged = FALSE /\ offline = FALSE /\ bad = FALSE /\ badDispatch = FALSE
Reserve == /\ phase = "idle" /\ phase' = "reserved" /\ reservedSource' = ~sourceFresh /\ charged' = FALSE
           /\ UNCHANGED <<sourceFresh, filterFresh, startedSource, filterRuns, offline, bad, badDispatch>>
Expire == /\ phase \in {"reserved", "running"} /\ sourceFresh /\ sourceFresh' = FALSE
          /\ UNCHANGED <<phase, filterFresh, reservedSource, startedSource, filterRuns, charged, offline, bad, badDispatch>>
Dispatch == /\ phase = "reserved" /\ phase' = "running"
            /\ startedSource' = (reservedSource \/ (~sourceFresh /\ Broken # "dispatch"))
            /\ badDispatch' = (~sourceFresh /\ ~reservedSource /\ Broken = "dispatch")
            /\ UNCHANGED <<sourceFresh, filterFresh, reservedSource, filterRuns, charged, offline, bad>>
Metered == /\ phase = "running" /\ offline' = TRUE
           /\ UNCHANGED <<phase, sourceFresh, filterFresh, reservedSource, startedSource, filterRuns, charged, bad, badDispatch>>
Finish == /\ phase = "running" /\ phase' = "done"
          /\ filterRuns' = filterRuns + (IF ~offline /\ ~filterFresh THEN 1 ELSE 0)
          /\ filterFresh' = (filterFresh \/ ~offline)
          /\ charged' = (IF Broken = "skip" THEN TRUE ELSE ~offline /\ (sourceFresh \/ startedSource \/ Broken = "completion"))
          /\ bad' = (Broken = "completion" /\ ~offline /\ ~sourceFresh /\ ~startedSource)
          /\ UNCHANGED <<sourceFresh, reservedSource, startedSource, offline, badDispatch>>
Retry == /\ phase = "done" /\ phase' = "idle" /\ offline' = FALSE
         /\ filterFresh' = (IF Broken = "repeat" THEN FALSE ELSE filterFresh)
         /\ UNCHANGED <<sourceFresh, reservedSource, startedSource, filterRuns, charged, bad, badDispatch>>
Next == Reserve \/ Expire \/ Dispatch \/ Metered \/ Finish \/ Retry
Spec == Init /\ [][Next]_vars
FreshAtDispatch == ~badDispatch
NoSkippedCharge == charged => ~offline
FreshAtCompletion == ~bad
OncePerCredit == filterRuns <= 1
=============================================================================
