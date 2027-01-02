-------------------------- MODULE PlaylistLookahead --------------------------
EXTENDS Naturals, FiniteSets
\* Only the queue head may settle. The next answer is disposable on stop, hold,
\* process death, storage failure, or a site pause. It never owns an add.
VARIABLES head, reading, ready, added, stopped
vars == <<head, reading, ready, added, stopped>>
Init == head = 1 /\ reading = {} /\ ready = {} /\ added = {} /\ stopped = FALSE
Read(i) == /\ ~stopped /\ i \in head..(head+1) /\ i \notin (reading \cup ready)
           /\ reading' = reading \cup {i} /\ UNCHANGED <<head, ready, added, stopped>>
Finish(i) == /\ i \in reading /\ reading' = reading \ {i} /\ ready' = ready \cup {i}
             /\ UNCHANGED <<head, added, stopped>>
Commit == /\ ~stopped /\ head \in ready /\ head' = head + 1
          /\ ready' = ready \ {head} /\ added' = added \cup {head}
          /\ UNCHANGED <<reading, stopped>>
Drop == /\ reading' = {} /\ ready' = {} /\ stopped' \in BOOLEAN
        /\ (stopped => stopped')
        /\ UNCHANGED <<head, added>>
Next == Commit \/ Drop \/ (\E i \in 1..4 : Read(i) \/ Finish(i))
Spec == Init /\ [][Next]_vars
Order == added = 1..(head-1)
Bound == Cardinality(reading \cup ready) <= 2
Stopped == stopped => (reading = {} /\ ready = {})
=============================================================================
