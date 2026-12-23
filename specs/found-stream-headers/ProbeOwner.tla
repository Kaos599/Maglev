------------------------------ MODULE ProbeOwner ------------------------------
EXTENDS Naturals, Sequences

CONSTANT Unguarded
VARIABLES started, stale, atClose, done
vars == <<started, stale, atClose, done>>

\* Longest round. Each prefix ending at a probe or refresh can also finish early.
\* Entering the header builder and asking for the target cookie are synchronous.
\* Distinct hosts require two more reads, each after the previous promise resolves.
Attempt == <<"targetCookie", "frameCookie", "pageCookie", "probe">>
Round == Attempt \o Attempt \o Attempt \o <<"cookie", "refresh">> \o Attempt
Init == /\ started = 0 /\ stale = FALSE /\ atClose = 0 /\ done = FALSE

\* The previous call may still be awaiting its result when the sheet changes.
Close == /\ ~done /\ ~stale
         /\ stale' = TRUE /\ atClose' = started
         /\ UNCHANGED <<started, done>>

\* Returning from an await and starting the next call share a JS turn.
Start == /\ ~done /\ started < Len(Round)
         /\ ~stale \/ Round[started + 1] = Unguarded
         /\ started' = started + 1
         /\ UNCHANGED <<stale, atClose, done>>

Finish == /\ ~done
          /\ stale \/ (started > 0 /\ Round[started] \in {"probe", "refresh"})
          /\ done' = TRUE
          /\ UNCHANGED <<started, stale, atClose>>

Next == Close \/ Start \/ Finish \/ (done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

NoNewWork == stale => started = atClose
=============================================================================
