-------------------------- MODULE HandoffPress --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES owner, pressed, inFlight, dispatches, stale
vars == <<owner, pressed, inFlight, dispatches, stale>>
Init == /\ owner = 1 /\ pressed = 0 /\ inFlight = FALSE
        /\ dispatches = 0 /\ stale = FALSE
Queue == /\ pressed = 0 /\ pressed' = owner
         /\ UNCHANGED <<owner, inFlight, dispatches, stale>>
Replace == /\ owner = 1 /\ owner' = 2 /\ inFlight' = FALSE /\ dispatches' = 0
           /\ UNCHANGED <<pressed, stale>>
\* The queued callback may be delivered twice before the loading state is committed.
Press == /\ pressed # 0 /\ dispatches < 2
         /\ pressed = owner \/ Broken = "owner"
         /\ ~inFlight \/ Broken = "double"
         /\ inFlight' = TRUE /\ dispatches' = dispatches + 1
         /\ stale' = (stale \/ pressed # owner)
         /\ UNCHANGED <<owner, pressed>>
Drop == /\ pressed # 0 /\ pressed' = 0
        /\ UNCHANGED <<owner, inFlight, dispatches, stale>>
Next == Queue \/ Replace \/ Press \/ Drop
Spec == Init /\ [][Next]_vars
CurrentPress == ~stale
OneRefresh == dispatches <= 1
=============================================================================
