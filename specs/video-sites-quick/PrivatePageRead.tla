-------------------------- MODULE PrivatePageRead --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES browserPrivate, lookup, captured, phase, account, handoff, left
vars == <<browserPrivate, lookup, captured, phase, account, handoff, left>>

Init == /\ browserPrivate \in BOOLEAN
        /\ lookup \in {"ok", "unavailable"}
        /\ captured = "unset" /\ phase = "input"
        /\ account = "none" /\ handoff = "none" /\ left = FALSE

Start == /\ phase = "input" /\ phase' = "looking"
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff, left>>

Capture == /\ phase = "looking" \/ (phase = "gone" /\ Design = "late")
           /\ captured' = IF browserPrivate \/ (lookup = "unavailable" /\ Design # "unknown-regular")
                          THEN "private" ELSE "regular"
           /\ phase' = "checking"
           /\ UNCHANGED <<browserPrivate, lookup, account, handoff, left>>

Leave == /\ phase = "looking" /\ phase' = "gone" /\ left' = TRUE
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff>>

BrowserChanges == /\ phase \notin {"input", "looking"}
                  /\ browserPrivate' = ~browserPrivate
                  /\ UNCHANGED <<lookup, captured, phase, account, handoff, left>>

Read == /\ phase \in {"checking", "retry"}
        /\ account' = IF captured = "private" /\ Design # "forgets" THEN "off" ELSE "auto"
        /\ phase' = "read"
        /\ UNCHANGED <<browserPrivate, lookup, captured, handoff, left>>

Retry == /\ phase = "read" /\ phase' = "retry"
         /\ UNCHANGED <<browserPrivate, lookup, captured, account, handoff, left>>

HandOff == /\ phase = "read" /\ phase' = "done"
           /\ handoff' = IF Design = "drops-handoff" THEN "regular" ELSE captured
           /\ UNCHANGED <<browserPrivate, lookup, captured, account, left>>

Next == Start \/ Capture \/ Leave \/ BrowserChanges \/ Read \/ Retry \/ HandOff
Spec == Init /\ [][Next]_vars
PrivateRead == captured = "private" => account \in {"none", "off"}
PrivateHandoff == captured = "private" => handoff \in {"none", "private"}
UnknownSafe == lookup = "unavailable" => captured # "regular"
NoReadAfterLeave == left => phase = "gone"
=============================================================================
