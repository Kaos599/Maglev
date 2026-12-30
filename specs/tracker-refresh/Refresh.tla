---- MODULE Refresh ----
EXTENDS Naturals
CONSTANT RejectStale
VARIABLES configured, active, outstanding, started, manual, cleared, staleWrite
vars == <<configured, active, outstanding, started, manual, cleared, staleWrite>>

Init == /\ configured = "A" /\ active = 0 /\ outstanding = {} /\ started = 0
        /\ manual = {} /\ cleared = FALSE /\ staleWrite = FALSE

Start(explicit) ==
    /\ started < 3
    /\ explicit \/ (active = 0 /\ ~cleared)
    /\ started' = started + 1
    /\ active' = started'
    /\ outstanding' = outstanding \cup {started'}
    /\ manual' = IF explicit THEN manual \cup {started'} ELSE manual
    /\ UNCHANGED <<configured, cleared, staleWrite>>

Clear == /\ ~cleared /\ cleared' = TRUE /\ configured' = "none" /\ active' = 0
         /\ UNCHANGED <<outstanding, started, manual, staleWrite>>

Finish(i, valid) ==
    /\ i \in outstanding
    /\ outstanding' = outstanding \ {i}
    /\ active' = IF i = active THEN 0 ELSE active
    /\ LET publish == valid /\ (i = active \/ ~RejectStale) IN
         /\ configured' = IF publish /\ i \in manual THEN "B" ELSE configured
         /\ cleared' = IF publish /\ i \in manual THEN FALSE ELSE cleared
         /\ staleWrite' = (staleWrite \/ (publish /\ i # active))
    /\ UNCHANGED <<started, manual>>

Next == Clear \/ (\E explicit \in BOOLEAN: Start(explicit))
              \/ (\E i \in outstanding, valid \in BOOLEAN: Finish(i, valid))
Spec == Init /\ [][Next]_vars
OnlyCurrentWrites == ~staleWrite
ClearPersists == cleared => configured = "none"
====
